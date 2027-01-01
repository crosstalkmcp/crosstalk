import { linkSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";

// Publish a fully written PID atomically. Never treat EPERM as evidence of a dead process.
export function claim(account: string) {
  const key = createHash("sha256").update(account).digest("hex");
  const file = join(tmpdir(), "crosstalk-" + key + ".pid");
  const temp = file + "." + randomUUID();
  const pid = String(process.pid);
  writeFileSync(temp, pid, { flag: "wx", mode: 0o600 });
  try {
    try { linkSync(temp, file); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      const owner = readFileSync(file, "utf8");
      if (!/^\d+$/.test(owner)) return;
      try { process.kill(Number(owner), 0); return; }
      catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ESRCH" || readFileSync(file, "utf8") !== owner) return;
        unlinkSync(file);
        linkSync(temp, file);
      }
    }
    return () => { if (readFileSync(file, "utf8") === pid) unlinkSync(file); };
  } finally { unlinkSync(temp); }
}
