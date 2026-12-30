import { chmodSync, lstatSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { codexConfig, hermesConfig, jsonConfig, stdio, url } from "./config.js";

type Client = {
  name: string;
  pack: string;
  file: string;
  skills: string;
  merge: (text?: string) => string | undefined;
  detected?: boolean;
  local?: boolean;
};

function clients(home: string, platform: string, env: NodeJS.ProcessEnv): Client[] {
  const linux = env.XDG_CONFIG_HOME && isAbsolute(env.XDG_CONFIG_HOME)
    ? env.XDG_CONFIG_HOME : join(home, ".config");
  const apps = platform === "darwin" ? join(home, "Library/Application Support")
    : platform === "win32" ? (env.APPDATA && isAbsolute(env.APPDATA) ? env.APPDATA : join(home, "AppData/Roaming"))
    : linux;
  const code = join(home, ".claude.json");
  const pi = join(home, ".pi/agent/mcp.json");
  const open = join(linux, "opencode/opencode.json");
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
    { name: "OpenCode", pack: "opencode", file: present(open + "c") ? open + "c" : open,
      skills: join(linux, "opencode/skills"), merge: jsonConfig(["mcp"], { type: "remote", url }, true) },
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

function save(path: string, text: string, before: ReturnType<typeof read>) {
  if (!before) {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    create(path, text);
    return;
  }
  const backup = path + ".bak-" + Date.now();
  for (let i = 0; ; i++) {
    try {
      create(i ? backup + "-" + i : backup, before.text, before.mode);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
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

function installSkill(client: Client, text: string, dry: boolean) {
  const path = join(client.skills, "crosstalk/SKILL.md");
  try {
    const previous = read(path);
    if (previous) return previous.text === text ? "unchanged" : "skipped (different skill)";
    if (!dry) save(path, text, undefined);
    return dry ? "would add" : "added";
  } catch {
    return "skipped (unsafe path or I/O error)";
  }
}

export function setup(dry: boolean, home = homedir(), platform: string = process.platform,
                      env = process.env, assets = new URL("../skills.json", import.meta.url)) {
  const skills = JSON.parse(readFileSync(assets, "utf8"));
  const lines: string[] = [];
  function row(name: string, transport: string, status: string, skill = "-") {
    lines.push([name.padEnd(16), transport.padEnd(10), status.padEnd(32), skill].join(" "));
  }
  row("Client", "Transport", dry ? "Config (dry run)" : "Config", "Skill");
  for (const client of clients(home, platform, env)) {
    const { name, pack, file, merge } = client;
    if (!(client.detected ?? directory(dirname(file)))) {
      row(name, "-", "skipped (not detected)");
      continue;
    }
    const transport = client.local ? "stdio" : "HTTP";
    try {
      if (typeof skills[pack] !== "string") throw Error();
      if (pack === "opencode" && file.endsWith(".jsonc") && present(file.slice(0, -1))) {
        row(name, transport, "skipped (two configs)");
        continue;
      }
      const before = read(file);
      const output = merge(before?.text);
      if (output !== undefined && !dry) save(file, output, before);
      const status = output === undefined ? "skipped (crosstalk exists)" : dry ? "would add" : "added";
      const skill = installSkill(client, skills[pack], dry);
      row(name, transport, status, skill + (pack === "claude" ? " (manual upload)" : ""));
    } catch {
      row(name, transport, "skipped (invalid or unsafe file)");
    }
  }
  for (const name of ["Claude web", "ChatGPT", "Grok Bot", "Orca", "Generic"]) row(name, "-", "skipped (unsupported)");
  return lines.join("\n");
}
