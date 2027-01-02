import { readFileSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { applyEdits, getNodeValue, modify, parseTree, type Node, type ParseError } from "jsonc-parser";
import { parse as toml } from "smol-toml";
import { isMap, parseDocument } from "yaml";

export const url = "https://crosstalkmcp.com/mcp";
// The installed module lives in dist/, the workspace build in dist/shim/.
const { version } = JSON.parse(readFileSync(findPackageJSON(import.meta.url)!, "utf8"));
export const stdio = { command: "npx", args: ["-y", `@crosstalkmcp/mcp@${version}`] };

function checkObject(value: unknown): asserts value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw Error();
}

// Inspect the syntax tree before editing. A normal object parse hides duplicate keys.
function inspect(node: Node) {
  const keys = new Set<string>();
  for (const child of node.children ?? []) {
    if (child.type === "property") {
      const key = child.children![0]!.value;
      if (keys.has(key)) throw Error();
      keys.add(key);
    }
    inspect(child);
  }
}

export function jsonConfig(path: string[], entry: object, comments = false) {
  return (input = "{}\n") => {
    const read = (text: string) => {
      const errors: ParseError[] = [];
      const root = parseTree(text, errors, { allowTrailingComma: comments, disallowComments: !comments });
      if (!root || errors.length || root.type !== "object") throw Error();
      inspect(root);
      let current = root;
      for (const key of path) {
        const child = current.children?.find(p => p.children![0]!.value === key);
        if (!child) return false;
        current = child.children![1]!;
        if (current.type !== "object") throw Error();
      }
      return current.children?.some(p => p.children![0]!.value === "crosstalk");
    };
    if (read(input)) return;
    const indent = input.match(/^([ \t]+)"/m)?.[1] ?? "  ";
    const output = applyEdits(input, modify(input, [...path, "crosstalk"], entry, {
      formattingOptions: { insertSpaces: !indent.includes("\t"), tabSize: indent.length,
        eol: input.includes("\r\n") ? "\r\n" : "\n" },
    }));
    if (!read(output)) throw Error();
    return output;
  };
}

export const openCodePlugin = "@crosstalkmcp/opencode-plugin";

export function openCodeConfig(input = "{}\n", major?: number) {
  const merged = mergeOpenCodeServer(input, major === 1);
  if (major !== 2) return { output: merged, plugin: "skipped" };
  const text = merged ?? input;
  const root = parseTree(text, [], { allowTrailingComma: true })!;
  const config = getNodeValue(root);
  // 2.7 normalizes the legacy singular key into the same list.
  for (const entries of [config.plugin, config.plugins]) {
    if (entries === undefined) continue;
    if (!Array.isArray(entries)) throw Error();
    for (const entry of entries) {
      const spec = typeof entry === "string" ? entry :
        Array.isArray(entry) && entries === config.plugin ? entry[0] : entry?.package;
      if (typeof spec !== "string") throw Error();
      if (spec === openCodePlugin || spec.startsWith(openCodePlugin + "@")) {
        return { output: merged, plugin: "present" };
      }
    }
  }
  const output = applyEdits(text, modify(text, config.plugins ? ["plugins", -1] : ["plugins"],
    config.plugins ? openCodePlugin : [openCodePlugin], {
      formattingOptions: { insertSpaces: true, tabSize: 2, eol: text.includes("\r\n") ? "\r\n" : "\n" }
    }));
  return { output, plugin: "added" };
}

function mergeOpenCodeServer(input: string, legacy: boolean) {
  const entry = { type: "remote", url };
  const v1 = jsonConfig(["mcp"], entry, true);
  const v2 = jsonConfig(["mcp", "servers"], entry, true);
  const errors: ParseError[] = [];
  const root = parseTree(input, errors, { allowTrailingComma: true, disallowComments: false });
  if (!root || errors.length || root.type !== "object") throw Error();
  inspect(root);
  const child = (node: Node | undefined, key: string): Node | undefined =>
    node?.type === "object" ? node.children?.find(p => p.children![0]!.value === key)?.children![1] : undefined;
  const mcp = child(root, "mcp");
  if (!mcp) return legacy ? v1(input) : v2(input);
  if (mcp.type !== "object") throw Error();

  // Keep either existing CrossTalk entry unchanged instead of creating a duplicate.
  if (child(mcp, "crosstalk")) return v1(input);
  const servers = child(mcp, "servers");
  // OpenCode v1 allowed a server itself to be named "servers" or "timeout".
  const legacyServer = (node: Node | undefined) =>
    !!node && (["type", "url", "command", "enabled"].some(key => !!child(node, key)));
  const v1Entries = (mcp.children ?? []).filter(p => {
    const key = p.children![0]!.value;
    const value = p.children![1]!;
    if (key === "servers" || key === "timeout") return legacyServer(value);
    return true;
  });
  if (servers && !legacyServer(servers)) return v2(input);
  // OpenCode v2 also reads the v1 format, so keep an existing v1 configuration as it is.
  if (v1Entries.length || (legacy && !child(mcp, "timeout"))) return v1(input);
  return v2(input);
}

export function codexConfig(input = "") {
  const servers = toml(input).mcp_servers;
  if (servers !== undefined) {
    checkObject(servers);
    if (Object.hasOwn(servers, "crosstalk")) return;
  }
  // An inline parent table is sealed. Reparse to reject illegal extensions.
  const nl = input.includes("\r\n") ? "\r\n" : "\n";
  const output = input + (input ? nl : "") + `[mcp_servers.crosstalk]${nl}url = "${url}"${nl}`;
  const result = toml(output).mcp_servers;
  checkObject(result);
  checkObject(result.crosstalk);
  if (result.crosstalk.url !== url) throw Error();
  return output;
}

export function hermesConfig(input = "") {
  const empty = !input.replace(/^\s*#.*$/gm, "").trim();
  const doc = parseDocument(empty ? input + "\n{}" : input, { merge: true });
  if (doc.errors.length || doc.warnings.length || !isMap(doc.contents)) throw Error();
  if (empty) doc.contents.flow = false;
  const servers = doc.get("mcp_servers", true);
  if (servers !== undefined && !isMap(servers)) throw Error();
  // Avoid modifying inherited settings or alias targets.
  if (doc.contents.has("<<") || (servers && (servers.anchor || servers.has("<<")))) throw Error();
  const values = doc.toJS();
  if (values.mcp_servers !== undefined) {
    checkObject(values.mcp_servers);
    if (Object.hasOwn(values.mcp_servers, "crosstalk")) return;
  }
  doc.setIn(["mcp_servers", "crosstalk"], stdio);
  return doc.toString();
}
