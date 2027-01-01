// Offline compile fixture for the subset of the 2.7 Promise adapter used here.
// OpenCode provides these modules at runtime. Omit this file when checking against installed peers.
type Contract = typeof import("../src/rpc.js").sidebar;
type Methods = Contract["methods"];
type Parse<T extends import("zod").ZodType> = import("zod").infer<T>;
type Calls = { [K in keyof Methods]: (input: Parse<Methods[K]["input"]>, options?: {location?: unknown}) => Promise<Parse<Methods[K]["output"]>> };
type Config = { type: "remote" | "local"; url: string; timeout?: {catalog?: number}; disabled?: boolean; oauth?: object | false; identity?: string };
type Editor = { get(k:string): Config | undefined; set(k:string, c:Config):void; update(k:string, fn:(c:Config)=>void):void };
type HostEvent =
  | {type:"mcp.resources.changed"|"experimental.mcp.event";data:{server:string}}
  | {type:"session.inbox.enqueued";data:{sessionID:string;item:{type:string;payload:{text:string;metadata?:Record<string,unknown>}}}}
  | {type:"session.status";data:{sessionID:string;status:{type:string}}}
  | {type:"session.idle"|"session.deleted";data:{sessionID:string}}
  | {type:"credential.updated"|"credential.switched"|"mcp.status.changed";data:unknown};
declare module "@opencode/plugin" {
  export namespace Plugin {
    interface Context {
      options: Record<string,unknown>;
      storage: { get(k:string):Promise<unknown>; set(k:string,v:unknown):Promise<void>; remove(k:string):Promise<void> };
      mcp: {
        transform(fn:(editor:Editor)=>void):Promise<unknown>; reload():Promise<void>;
        list():Promise<{data:{name:string;integrationID?:string;status:{status:string}}[]}>;
      };
      integration: {
        connection: {
          active(id:string): Promise<{type:string;id:string}|undefined>;
          resolve(connection:object): Promise<{type:string;access:string;expires:number}|undefined>;
        };
        oauth:{ connect(input:{integrationID:string;methodID:string}):Promise<{data:{url:string;time:{expires:number}}}> };
      };
      experimental: {automation: {list():Promise<{status:string;trigger:{type:string;server:string;event:string;args?:Record<string,unknown>}}[]>}};
      event: {subscribe(opts:{types:HostEvent["type"][];signal:AbortSignal}):AsyncIterable<HostEvent>};
      session: {
        synthetic(input:{id:string;sessionID:string;text:string;description:string;metadata:object;delivery:"queue"}):Promise<unknown>;
        hook(key:"prompt",fn:(e:{sessionID:string;metadata?:Record<string,unknown>})=>void):Promise<unknown>;
        hook(key:"context",fn:(e:{sessionID:string;messages:{role:string;content:unknown;metadata?:Record<string,unknown>}[]})=>void):Promise<unknown>;
      };
      permission: { hook(key:"evaluate",fn:(e:{sessionID:string;action:string;effect:"ask"|"allow"|"deny"})=>void):Promise<unknown> };
      tool: { hook(key:"execute.after",fn:(e:{sessionID:string;status:string;tool:string;info?:{options?:{namespace?:string};name:string};result:unknown;input:unknown})=>Promise<void>):Promise<unknown> };
      rpc: {register(definition:Contract, methods:Calls):Promise<{events:{emit(name:"changed",data:object):Promise<void>}}>};
    }
    function define(plugin:{id:string;setup(ctx:Context):Promise<()=>Promise<void>>}):typeof plugin;
  }
}
declare module "@opencode/plugin/tui" {
  export namespace Plugin {
    interface Context {
      client: {session:{prompt(input:{sessionID:string;text:string;delivery:"queue"}):Promise<unknown>};rpc(d:Contract):Calls & {events:{on(k:"changed",fn:()=>void):()=>void}}};
      theme:{text:{base:string;muted:string}};
      data:{session:{get(id:string):{location:unknown}|undefined};on(k:"server.connected",fn:()=>void):()=>void};
      keymap:{layer(fn:()=>{commands:{id:string;title:string;run(input?:string):void|Promise<void>}[]}):void};
      ui:{slot(claim:{append:"sidebar.content";render(props:{sessionID:string}):unknown}):void};
    }
    function define(plugin:{id:string;setup(ctx:Context):void}):typeof plugin;
  }
}
declare namespace JSX {
  interface ElementChildrenAttribute { children: unknown }
  interface IntrinsicElements { box:object; text:object; b:object }
}
declare module "solid-js" {
  export function createSignal<T>(initial:T):[()=>T,(value:T)=>void];
  export function onCleanup(fn:()=>void):void;
  export function createEffect(fn:()=>void):void;
  export function For<T>(props:{each:T[];children:(item:T)=>unknown}):unknown;
  export function Show(props:{when:unknown;fallback?:unknown;children:unknown}):unknown;
}
