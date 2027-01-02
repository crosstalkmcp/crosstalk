import { spawnSync } from "node:child_process";
import { userInfo } from "node:os";
import { dirname, join, relative, resolve } from "node:path";

export function eligible(env: NodeJS.ProcessEnv, home: string, uid: number, exe: string,
                         dir: string, platform: string) {
  if ("CI" in env || env.CROSSTALK_SKIP_SETUP === "1" || uid === 0 || env.SUDO_USER || env.SUDO_UID ||
      env.npm_config_global !== "true" || env.npm_command !== "install" ||
      env.npm_config_prefix || env.NPM_CONFIG_PREFIX || !env.npm_config_global_prefix) return false;
  const windows = platform === "win32";
  const prefix = windows ? join(home, "AppData/Roaming/npm") : dirname(dirname(exe));
  const inside = (path: string) => resolve(path).startsWith(resolve(home) + (windows ? "\\" : "/"));
  const expected = join(prefix, windows ? "" : "lib", "node_modules/@crosstalkmcp/mcp/dist");
  return (windows ? env.USERPROFILE : env.HOME) === home && (!env.HOME || env.HOME === home) &&
    inside(prefix) && !relative(prefix, env.npm_config_global_prefix) && !relative(expected, dir) &&
    !/[\\/]_npx[\\/]/.test(dir) &&
    [env.APPDATA, env.XDG_CONFIG_HOME].every(path => !path || inside(path));
}

export function runSetup(script: string, timeout = 10000) {
  const result = spawnSync(process.execPath, [script, "setup"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", 2], timeout, killSignal: "SIGKILL",
  });
  for (const line of (result.stdout ?? "").split("\n")) {
    if (line.startsWith("Note: ")) process.stderr.write(line + "\n");
  }
  return result.status === 0;
}

if (import.meta.main) {
  try {
    const { homedir, uid } = userInfo();
    if (eligible(process.env, homedir, uid, process.execPath, import.meta.dirname, process.platform)) {
      if (!runSetup(join(import.meta.dirname, "index.js"))) console.error("CrossTalk MCP setup did not finish.");
      console.error("Undo by removing the added crosstalk server, skill and OpenCode plugin or restoring the .bak-* configs.");
    }
  } catch {
    console.error("CrossTalk MCP automatic setup skipped.");
  } finally {
    process.exitCode = 0;
  }
}
