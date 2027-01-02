#!/usr/bin/env node
import { createInterface } from "node:readline";
import { OAuthClient } from "./oauth-client.js";

const args = process.argv.slice(2);
if (args.length === 0) {
  await serve();
} else if (args[0] === "setup" && new Set(args).size === args.length &&
    args.slice(1).every(arg => arg === "--dry-run" || arg === "--opencode-project")) {
  const { setup } = await import("./setup.js");
  console.log(setup(args.includes("--dry-run"), args.includes("--opencode-project") ? process.cwd() : undefined));
} else {
  console.error("Usage: crosstalkmcp [setup [--dry-run] [--opencode-project]]");
  process.exitCode = 1;
}

async function serve() {
  const client = new OAuthClient();
  for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    let id: unknown = null;
    try {
      const message = JSON.parse(line);
      id = message.id;
      for (const reply of await client.forward(message)) process.stdout.write(JSON.stringify(reply) + "\n");
    } catch {
      if (id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc:"2.0", id,
        error:{code:-32603,message:"CrossTalk MCP request failed"} }) + "\n");
    }
  }
}
