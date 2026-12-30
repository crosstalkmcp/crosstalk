import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { once } from "node:events";
import { z } from "zod";

type Options = { base?: string; file?: string; open?: (url: string) => void | Promise<void> };
const random = () => randomBytes(32).toString("base64url");
const pair = z.object({ access_token:z.string().min(1), refresh_token:z.string().min(1), expires_in:z.number().positive() });
const saved = pair.extend({ client_id:z.string(), base:z.string(), expires:z.number() });

export class OAuthClient {
  private readonly base: string;
  private readonly file: string;
  private readonly open: NonNullable<Options["open"]>;
  private credentials?: z.infer<typeof saved>;

  constructor(options: Options = {}) {
    this.base = options.base ?? "https://crosstalkmcp.com";
    this.file = options.file ?? join(homedir(), ".crosstalk-mcp", "session.json");
    this.open = options.open ?? (url => { process.stderr.write("Sign in with Google at " + url + "\n"); });
  }

  private async json(url: string, body?: URLSearchParams | string) {
    const response = await fetch(url, { redirect:"error", signal:AbortSignal.timeout(15000),
      ...(body ? { method:"POST", body, headers: typeof body === "string" ? { "content-type":"application/json" } : {} } : {}) });
    const data = await response.json();
    if (!response.ok && data.error !== "invalid_grant") throw new Error("OAuth request failed");
    return data;
  }

  private async discover() {
    const resource = await this.json(this.base + "/.well-known/oauth-protected-resource");
    if (resource.resource !== this.base + "/mcp" || !resource.authorization_servers.includes(this.base))
      throw new Error("Unexpected resource");
    const doc = await this.json(this.base + "/.well-known/oauth-authorization-server");
    if (doc.issuer !== this.base || !doc.code_challenge_methods_supported.includes("S256") ||
        [doc.authorization_endpoint,doc.registration_endpoint,doc.token_endpoint].some(url => new URL(url).origin !== this.base))
      throw new Error("Unexpected issuer");
    return doc;
  }

  private async save(client_id: string, result: unknown) {
    const tokens = pair.parse(result);
    const data = { ...tokens, client_id, base:this.base, expires:Date.now()+tokens.expires_in*1000 };
    await mkdir(dirname(this.file), { recursive:true, mode:0o700 });
    const tmp = this.file + "." + random();
    await writeFile(tmp, JSON.stringify(data), { mode:0o600, flag:"wx" });
    await rename(tmp, this.file);
    this.credentials = data;
    return data.access_token;
  }

  private async login() {
    const doc = await this.discover();
    const state = random(), code_verifier = random();
    const server = createServer();
    try {
      server.listen(0,"127.0.0.1");
      await once(server,"listening");
      const address = server.address();
      if (!address || typeof address === "string") throw new Error("Missing listener");
      const redirect_uri = "http://127.0.0.1:" + address.port + "/callback";
      const {client_id} = await this.json(doc.registration_endpoint, JSON.stringify({
        client_name:"CrossTalk MCP stdio", redirect_uris:[redirect_uri], token_endpoint_auth_method:"none",
        grant_types:["authorization_code","refresh_token"], response_types:["code"],
      }));
      const url = new URL(doc.authorization_endpoint);
      url.search = new URLSearchParams({ client_id,redirect_uri,response_type:"code",state,
        scope:"mcp offline_access",resource:this.base+"/mcp",code_challenge_method:"S256",
        code_challenge:createHash("sha256").update(code_verifier).digest("base64url") }).toString();
      const code = await new Promise<string>((resolve,reject) => {
        const timeout = setTimeout(() => reject(new Error("Sign-in timed out")), 600000);
        server.once("close", () => clearTimeout(timeout));
        server.on("request",(req,res) => {
          if (!req.url?.startsWith("/callback?")) {
            res.writeHead(404).end();
            return;
          }
          const callback = new URL(req.url, redirect_uri);
          res.setHeader("cache-control","no-store");
          res.setHeader("referrer-policy","no-referrer");
          if (req.method !== "GET" || callback.pathname !== "/callback" || callback.searchParams.get("state") !== state) {
            res.writeHead(400).end("Invalid callback");
            return;
          }
          const code = callback.searchParams.get("code");
          if (!code || callback.searchParams.has("error")) {
            res.writeHead(400).end("Sign-in cancelled");
            reject(new Error("Access denied"));
          } else {
            res.end("Return to your MCP client. You may close this window.");
            resolve(code);
          }
        });
        Promise.resolve(this.open(url.href)).catch(reject);
      });
      return this.save(client_id, await this.json(doc.token_endpoint, new URLSearchParams({
        grant_type:"authorization_code",code,client_id,redirect_uri,code_verifier,resource:this.base+"/mcp",
      })));
    } finally { server.close(); }
  }

  private async access(force = false) {
    if (!this.credentials) {
      try {
        const data = saved.parse(JSON.parse(await readFile(this.file,"utf8")));
        if (data.base === this.base) this.credentials = data;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
    }
    const current = this.credentials;
    if (current) {
      if (!force && current.expires > Date.now()+15000) return current.access_token;
      const doc = await this.discover();
      const result = await this.json(doc.token_endpoint, new URLSearchParams({
        grant_type:"refresh_token",client_id:current.client_id,refresh_token:current.refresh_token,resource:this.base+"/mcp",
      }));
      if (result.error !== "invalid_grant") return this.save(current.client_id,result);
      this.credentials = undefined;
    }
    return this.login();
  }

  async forward(message: unknown) {
    const send = async (refresh: boolean) => fetch(this.base+"/mcp", {
      method:"POST",redirect:"error",body:JSON.stringify(message),
      headers:{ authorization:"Bearer "+await this.access(refresh), "content-type":"application/json",
        accept:"application/json, text/event-stream" },
    });
    let response = await send(false);
    if (response.status === 401) {
      await response.body?.cancel();
      response = await send(true);
    }
    if (!response.ok) throw new Error("MCP request failed");
    const text = await response.text();
    if (!text.trim()) return [];
    if (!response.headers.get("content-type")?.includes("text/event-stream")) return [JSON.parse(text)];
    return text.split(/\r?\n\r?\n/).map(event => event.split(/\r?\n/).filter(line => line.startsWith("data:"))
      .map(line => line.slice(5)).join("\n")).filter(data => data.trim()).map(data => JSON.parse(data));
  }
}
