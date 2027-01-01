import { z } from "zod";
import type { Plugin } from "@opencode/plugin";
import { spawn } from "node:child_process";

export async function delay(ms: number, signal: AbortSignal) {
  if (signal.aborted) return;
  await new Promise<void>(resolve => {
    const finish = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    };
    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish, { once: true });
  });
}

export const endpoint = "https://crosstalkmcp.com/mcp";
export const unsupported = "This CrossTalk connection isn't supported by the plugin";
export class SignedOut extends Error {}
export class RetryLater extends Error {
  constructor(readonly ms: number) { super("Retry later"); }
}

type Login = { id: string; access: string; expires: number; url: string };
export const uri = "crosstalk://sidebar/snapshot";
const resource = z.strictObject({ uri: z.literal(uri) });
const page = z.strictObject({ cursor: z.string().optional() });
const metadata = z.discriminatedUnion("name", [
  z.strictObject({ name: z.literal("list_rooms"), arguments: page }),
  z.strictObject({ name: z.literal("list_invites"), arguments: page }),
  z.strictObject({ name: z.literal("get_rooms_for_chat"), arguments: z.strictObject({ chat_id: z.string() }) }),
  z.strictObject({ name: z.literal("check_inbox"), arguments: z.strictObject({
    has_new_only: z.literal(true), room_id: z.string(), chat_id: z.string()
  }) })
]);
const subscription = z.strictObject({
  name: z.literal("crosstalk.message"), arguments: z.strictObject({}), cursor: z.string().nullable()
});
const pending = new Map<string, number>();
const reconnects = new Map<string, { access: string; done: Promise<void> }>();

export class Auth {
  private url?: string;
  private toggle = false;
  private retryAt = 0;
  constructor(private ctx: Plugin.Context, private busy: () => boolean) {}

  async install() {
    await this.ctx.mcp.transform(editor => {
      if (!editor.get("crosstalk")) editor.set("crosstalk", { type: "remote", url: endpoint });
      const config = editor.get("crosstalk");
      this.url = undefined;
      if (config?.type !== "remote" || config.disabled || config.oauth === false || config.identity ||
          !/^https:\/\/crosstalkmcp\.com\/mcp(?:\?[^#\s]*)?$/.test(config.url)) return;
      this.url = config.url;
      if (this.toggle) editor.update("crosstalk", server => {
        server.timeout = { ...server.timeout, catalog: (server.timeout?.catalog ?? 30000) + 1 };
      });
    });
    await this.ctx.mcp.reload();
  }

  private async server() {
    const { data } = await this.ctx.mcp.list();
    const entry = data.find(s => s.name === "crosstalk");
    if (entry?.status.status === "disabled") throw new SignedOut("disconnected");
    if (!this.url || !entry?.integrationID) throw new SignedOut(unsupported);
    return { integrationID: entry.integrationID, status: entry.status.status, url: this.url };
  }

  async signIn() {
    const { integrationID } = await this.server();
    if ((pending.get(integrationID) ?? 0) > Date.now()) return;
    pending.set(integrationID, Date.now() + 120000);
    try {
      const { data } = await this.ctx.integration.oauth.connect({ integrationID, methodID: integrationID });
      const url = new URL(data.url);
      if (url.origin !== new URL(endpoint).origin || url.username || url.password) throw Error();
      pending.set(integrationID, data.time.expires);
      const [cmd, ...args] = process.platform === "darwin" ? ["open"] :
        process.platform === "win32" ? ["rundll32", "url.dll,FileProtocolHandler"] : ["xdg-open"];
      const child = spawn(cmd, [...args, url.href], { stdio: "ignore", detached: true });
      child.on("error", () => pending.delete(integrationID));
      child.unref();
    } catch {
      pending.delete(integrationID);
      throw new SignedOut("Use /mcps to sign in");
    }
  }

  async read(id?: string): Promise<Login> {
    const { integrationID, url, status } = await this.server();
    if (status === "needs_auth") throw new SignedOut("signed out");
    const api = this.ctx.integration.connection;
    const connection = await api.active(integrationID);
    if (connection?.type !== "credential" || (id && connection.id !== id)) throw new SignedOut("signed out");
    const value = await api.resolve(connection);
    if (value?.type !== "oauth" || !value.access || this.url !== url) throw new SignedOut("signed out");
    return { id: connection.id, url, access: value.access, expires: value.expires };
  }

  private async renew(old: Login, signal: AbortSignal) {
    const current = await this.read(old.id);
    if (current.access !== old.access) return current;
    if (this.busy()) throw new RetryLater(5000);
    const previous = reconnects.get(old.id);
    if (previous?.access === old.access) await previous.done;
    else {
      const done = this.reload(old, signal);
      reconnects.set(old.id, { access: old.access, done });
      await done;
    }
    const next = await this.read(old.id);
    if (next.access === old.access) throw new SignedOut("signed out");
    return next;
  }

  private async reload(old: Login, signal: AbortSignal) {
    const server = await this.server();
    if (server.status !== "connected" || server.url !== old.url) throw new SignedOut("signed out");
    signal.throwIfAborted();
    this.toggle = !this.toggle;
    await this.ctx.mcp.reload();
    for (let i = 0; i < 20; i++) {
      if ((await this.read(old.id)).access !== old.access) break;
      await delay(500, signal);
      signal.throwIfAborted();
    }
  }

  forget(id: string) { reconnects.delete(id); }

  async post(id: string, method: string, params: Record<string, unknown>, signal: AbortSignal) {
    const schema = method === "resources/read" ? resource : method === "tools/call" ? metadata : method === "events/list" ? page :
      method === "events/stream" || method === "events/poll" ? subscription : undefined;
    const valid = schema?.safeParse(params);
    if (!valid?.success) throw Error("Unsupported operation");
    params = valid.data;
    if (Date.now() < this.retryAt) throw new RetryLater(this.retryAt - Date.now());
    let login = await this.read(id);
    const version = "2026-07-28";
    const send = () => {
      signal.throwIfAborted();
      if (login.url !== this.url || (login.expires && login.expires <= Date.now())) throw new SignedOut("signed out");
      return fetch(login.url, {
        method: "POST", redirect: "error", signal,
        headers: {
          Authorization: "Bearer " + login.access, Accept: "application/json, text/event-stream",
          "Content-Type": "application/json", "MCP-Protocol-Version": version, "Mcp-Method": method,
          ...(method === "tools/call" ? { "Mcp-Name": String(params.name) } : method === "resources/read" ? { "Mcp-Name": uri } : {})
        },
        body: JSON.stringify({ jsonrpc: "2.0", id: crypto.randomUUID(), method, params: {
          ...params, _meta: {
            "io.modelcontextprotocol/protocolVersion": version,
            "io.modelcontextprotocol/clientInfo": { name: "opencode", version: "2.7.0" },
            "io.modelcontextprotocol/clientCapabilities": { extensions: { "io.modelcontextprotocol/events": {} } }
          }
        } })
      });
    };
    let response = login.expires && login.expires <= Date.now() ? undefined : await send();
    if (!response || response.status === 401) {
      await response?.body?.cancel();
      login = await this.renew(login, signal);
      response = await send();
    }
    if (response.ok) return response;
    await response.body?.cancel();
    if (response.status === 401) throw new SignedOut("signed out");
    if (response.status === 429) {
      const value = response.headers.get("retry-after") || "30";
      const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
      this.retryAt = Date.now() + Math.max(1000, ms || 30000);
      throw new RetryLater(this.retryAt - Date.now());
    }
    throw Error("CrossTalk request failed");
  }
}
