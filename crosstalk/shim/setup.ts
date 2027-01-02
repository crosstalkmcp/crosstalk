import { spawnSync } from "node:child_process";
import { chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { codexConfig, hermesConfig, jsonConfig, openCodeConfig, openCodePlugin, stdio, url } from "./config.js";

type Client = {
  name: string;
  pack: string;
  file: string;
  skills: string;
  merge: (text: string | undefined, notes: string[], dry: boolean) => string | undefined;
  detected?: boolean;
  local?: boolean;
  ambiguous?: boolean;
};

function clients(home: string, platform: string, env: NodeJS.ProcessEnv, project?: string): Client[] {
  const linux = env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME)
    ? env.XDG_CONFIG_HOME : join(home, ".config");
  const apps = platform === "darwin" ? join(home, "Library/Application Support")
    : platform === "win32" ? (env.APPDATA && isAbsolute(env.APPDATA) ? env.APPDATA : join(home, "AppData/Roaming"))
    : linux;
  const code = join(home, ".claude.json");
  const pi = join(home, ".pi/agent/mcp.json");
  const openDir = project ?? join(linux, "opencode");
  const candidates = (project ? [project, join(project, ".opencode")] : [openDir])
    .flatMap(dir => [join(dir, "opencode.json"), join(dir, "opencode.jsonc")]).filter(present);
  const check = spawnSync("opencode", ["--version"], { env, encoding: "utf8", timeout: 3000 });
  const major = check.status === 0
    ? Number(/^(?:opencode\s+)?v?(\d+)\.\d+\.\d+\b/i.exec(check.stdout.trim())?.[1]) : undefined;
  const openCode: Client = {
    name: "OpenCode", pack: "opencode", file: candidates[0] ?? join(openDir, "opencode.json"),
    ambiguous: candidates.length > 1,
    detected: !!project || !!major || directory(openDir),
    skills: project ? join(project, ".opencode/skills") : join(linux, "opencode/skills"),
    merge: (text, notes, dry) => {
      const { output, plugin } = openCodeConfig(text, major);
      const action = plugin === "added" ? (dry ? "would add" : "added") : plugin === "present" ? "already configured" :
        "skipped (requires detected OpenCode 2.x)";
      notes.push("Note: OpenCode " + openCodePlugin + " — " + action + " (" + openCode.file + ").");
      return output;
    },
  };
  if (project) return [openCode];
  const mcp = (entry: object) => jsonConfig(["mcpServers"], entry);
  return [
    { name: "Claude Code", pack: "claude-code", file: code, skills: join(home, ".claude/skills"),
      detected: present(code) || directory(join(home, ".claude")), merge: mcp({ type: "http", url }) },
    { name: "Claude Desktop", pack: "claude", file: join(apps, "Claude/claude_desktop_config.json"),
      skills: join(apps, "Claude/skills"), merge: mcp(stdio), local: true },
    { name: "Cursor", pack: "cursor", file: join(home, ".cursor/mcp.json"),
      skills: join(home, ".cursor/skills"), merge: mcp({ url }) },
    { name: "Codex", pack: "codex", file: join(home, ".codex/config.toml"),
      skills: join(home, ".agents/skills"), merge: codexConfig },
    { name: "Gemini CLI", pack: "gemini-cli", file: join(home, ".gemini/settings.json"),
      skills: join(home, ".gemini/skills"), merge: mcp({ httpUrl: url }) },
    { name: "Windsurf", pack: "generic", file: join(home, ".codeium/windsurf/mcp_config.json"),
      skills: join(home, ".codeium/windsurf/skills"), merge: mcp({ serverUrl: url }) },
    { name: "VS Code", pack: "generic", file: join(apps, "Code/User/mcp.json"),
      skills: join(home, ".copilot/skills"), merge: jsonConfig(["servers"], { type: "http", url }, true) },
    openCode,
    { name: "OpenClaw", pack: "openclaw", file: join(home, ".openclaw/openclaw.json"),
      skills: join(home, ".openclaw/skills"), merge: jsonConfig(["mcp", "servers"], { transport: "streamable-http", url }, true) },
    { name: "Hermes", pack: "hermes", file: join(home, ".hermes/config.yaml"),
      skills: join(home, ".hermes/skills"), merge: hermesConfig, local: true },
    { name: "Pi adapter", pack: "pi", file: pi, detected: present(pi),
      skills: join(home, ".pi/agent/skills"), merge: mcp({ url, auth: "oauth" }) },
  ];
}

function present(path: string) {
  try { return !!lstatSync(path, { throwIfNoEntry: false }); }
  catch { return false; }
}

function directory(path: string) {
  try { return lstatSync(path).isDirectory(); }
  catch { return false; }
}

function read(path: string) {
  for (let dir = dirname(path); dir !== dirname(dir); dir = dirname(dir)) {
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) throw Error();
  }
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat) return;
  if (!stat.isFile() || stat.nlink !== 1) throw Error();
  const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(readFileSync(path));
  return { text, mode: stat.mode & 0o777 };
}

function create(path: string, text: string, mode = 0o600) {
  writeFileSync(path, text, { flag: "wx", mode: 0o600 });
  chmodSync(path, mode);
}

function save(path: string, text: string, before: ReturnType<typeof read>, backupFile = true) {
  if (!before) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    create(path, text);
    return;
  }
  if (backupFile) {
    const backup = path + ".bak-" + Date.now();
    for (let i = 0; ; i++) {
      try {
        create(i ? backup + "-" + i : backup, before.text, before.mode);
        break;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      }
    }
  }
  const temp = path + "." + randomUUID();
  create(temp, text, before.mode);
  try {
    const current = read(path);
    if (current?.text !== before.text || current.mode !== before.mode) throw Error();
    renameSync(temp, path);
  } finally {
    if (present(temp)) unlinkSync(temp);
  }
}

const digest = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

// SHA-256 of every skill shipped in the published 0.1.0 and 0.1.1 skills.json files.
// Those versions did not write a marker.
const legacySkills = new Set([
  "aead6e11cd5b6df4f4434b4266df018c28c91667dd3b27b44ae562bf5b325849", // 0.1.0 grok-bot
  "68531d9d62a3310a0c062d8da1d9e8f20a8aa29b0b9da0a20d12a41247eb6f88", // 0.1.0 codex
  "cb87f2dafa18d7cc542a03d61850b41b73a4723c1570cabf7f2c6ecf8c329a65", // 0.1.0 claude-code
  "52bd88c481980d7b48666d30b600ed5b7ee8c71931e4d4f4445f1db5212f9476", // 0.1.0 claude
  "c6129189c3576674ca27b2f3a35ff8de5e5c2c72d66048e4c46163367984fe45", // 0.1.0 chatgpt
  "1cf5972137949d9137cbb0e3fb76f312062af9b02af590e381603108e2a3ad29", // 0.1.0 openclaw
  "999c8d41e107d6ba734dcc88b1f95ed903b07497981c5bd1c3a966781aa8dde0", // 0.1.0 hermes
  "0f10d3a0fc9e81d58e01fd97accf6b3f449333919cc40003178c8612b1ed2707", // 0.1.0 orca
  "814bc2f8e9d9d4c84dc325fbea9fdcd1b34c3a322e02467ec5a332aca9af209c", // 0.1.0 opencode
  "0c20830c2faa82914bcbd1e4d52abce6d3af0e2443e9a55ffea4b417a4de4e9b", // 0.1.0 pi
  "99cf01ed0c240e547c1a66b82a9f850bb45a8ec38718678d756596e81c20f705", // 0.1.0 cursor
  "4fecff789c89c2a60eb27ac23ca371ec99b5f6e6fffeed9eb959dc70fbfda095", // 0.1.0 gemini-cli
  "55356736e975c1820e2d0f8d5a2a6fc7159afb89e7d8b7a816f4e7efcea6fa8b", // 0.1.0 generic
  "90bb679c876813d056ea8ab51d52ea614b4959b893658570c7ea43c3a4310fa8", // 0.1.1 grok-bot
  "1ca87048b148962b5762b8c9ebac6adb39f1184a9a848f97d00bdb1439c06fb6", // 0.1.1 codex
  "77a2affccf41147ce7f7e9caf1b882b3d8969b18d3e2fe326c6a4c47348cb5cd", // 0.1.1 claude-code
  "48803e5a8f5c7f8cc7a5d3e169cf0925678b414517d0303fecf9e89df3aa3449", // 0.1.1 claude
  "9e36f6613b54163ce7832e0c2af09768996b0f6903a0129e0eb4f023b312d5c8", // 0.1.1 chatgpt
  "84205452b931b2102c6f5e48ca22f6672f53979fe07b6e8152dae7eb44feedb3", // 0.1.1 openclaw
  "16a8eb44a837028d722aa58afd812f6c0f8e9d23c1e36a7503b3101f1ce8182c", // 0.1.1 hermes
  "f78002b00c5ae4ad9cf7731c28c574490cac9374f2d4d5ba22fc1efc8d016d8c", // 0.1.1 orca
  "b23a8a686ea7db9186b42016d09e0e75a0f16c3b492f54847a30264868958d6d", // 0.1.1 opencode
  "a6c3bdc275478878bda3ddf8b877c07e6470ec75956e943b0c4a4071c8491722", // 0.1.1 pi
  "6b0b21ac06634fe761bc8f0e1011e523e32c0e33120f419e7af7b3e5f2c4a01b", // 0.1.1 cursor
  "f196ff4b07af50b5e9b7023fb816039cc2a5d893b68c83033586e511f769b68a", // 0.1.1 gemini-cli
  "eb84221f27d6561d727129740f100fc7766c30ef862954ce2bf338fd47c77147", // 0.1.1 generic
]);

function parseMarker(text: string | undefined): string | undefined {
  if (text === undefined) return;
  try {
    const marker = JSON.parse(text);
    if (marker && marker.file === "SKILL.md" && typeof marker.sha256 === "string" &&
        /^[a-f0-9]{64}$/.test(marker.sha256)) return marker.sha256;
  } catch {
    // An invalid marker never authorizes overwriting the installed skill.
  }
  return undefined;
}

function installSkill(client: Client, text: string, dry: boolean, notes: string[]) {
  const dir = join(client.skills, "crosstalk");
  const path = join(dir, "SKILL.md");
  const markerPath = join(dir, ".crosstalk-skill.json");
  const nextPath = join(dir, "SKILL.new.md");
  try {
    const previous = read(path);
    const marker = read(markerPath);
    const desired = digest(text);
    const record = () => {
      if (parseMarker(marker?.text) === desired) return;
      if (!dry) save(markerPath, JSON.stringify({ file: "SKILL.md", sha256: desired }, null, 2) + "\n",
        marker, false);
    };
    if (!previous) {
      if (!dry) save(path, text, undefined);
      record();
      return dry ? "would add" : "added";
    }
    const current = digest(previous.text);
    if (previous.text === text) {
      const recorded = parseMarker(marker?.text) === desired;
      record();
      if (recorded) return "unchanged";
      return dry ? "unchanged (would record marker)" : "unchanged (recorded marker)";
    }
    const managed = marker
      ? parseMarker(marker.text) === current
      : legacySkills.has(current);
    if (managed) {
      if (!dry) save(path, text, previous, false);
      record();
      return dry ? "would update" : "updated";
    }
    const next = read(nextPath);
    if (!dry && next?.text !== text) save(nextPath, text, next);
    const reason = marker ? "it was edited or its install marker is invalid" :
      "it differs from every known generated version and has no install marker";
    if (dry) {
      notes.push("Note: " + path + " would be left unchanged because " + reason +
        ". Setup would write the new skill to " + nextPath + ".");
      return "would keep edited skill and write SKILL.new.md";
    }
    notes.push("Note: " + path + " was left unchanged because " + reason +
      ". The new skill is in " + nextPath + "; merge it into SKILL.md or replace SKILL.md with it, then remove SKILL.new.md.");
    return "kept (different skill; see SKILL.new.md)";
  } catch {
    return "skipped (unsafe path or I/O error)";
  }
}

export function setup(dry: boolean, project?: string, home = homedir(), platform: string = process.platform,
                      env = process.env, assets = new URL("../skills.json", import.meta.url)) {
  const skills = JSON.parse(readFileSync(assets, "utf8"));
  const lines: string[] = [];
  const notes: string[] = [];
  function row(name: string, transport: string, status: string, skill = "-") {
    lines.push([name.padEnd(16), transport.padEnd(10), status.padEnd(32), skill].join(" "));
  }
  row("Client", "Transport", dry ? "Config (dry run)" : "Config", "Skill");
  for (const client of clients(home, platform, env, project)) {
    const { name, pack, file, merge } = client;
    if (!(client.detected ?? directory(dirname(file)))) {
      row(name, "-", "skipped (not detected)");
      continue;
    }
    const transport = client.local ? "stdio" : "HTTP";
    try {
      if (typeof skills[pack] !== "string") throw Error();
      if (client.ambiguous) {
        row(name, transport, "skipped (two configs or more)");
        continue;
      }
      const before = read(file);
      const changes: string[] = [];
      const output = merge(before?.text, changes, dry);
      if (output !== undefined && !dry) save(file, output, before);
      notes.push(...changes);
      const status = output === undefined ? "skipped (crosstalk exists)" : dry ? "would add" : "added";
      const skill = installSkill(client, skills[pack], dry, notes);
      row(name, transport, status, skill + (pack === "claude" ? " (manual upload)" : ""));
    } catch {
      row(name, transport, "skipped (invalid or unsafe file)");
    }
  }
  if (!project) for (const name of ["Claude web", "ChatGPT", "Grok Bot", "Orca", "Generic"]) row(name, "-", "skipped (unsupported)");
  if (notes.length) lines.push("", ...notes);
  return lines.join("\n");
}
