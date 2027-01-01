import { Plugin } from "@opencode/plugin";
import { Auth, SignedOut } from "./auth.js";
import { Listener } from "./listener.js";
import { State, object } from "./state.js";
import { Guard } from "./guard.js";
import { claim } from "./lock.js";
import { sidebar } from "./rpc.js";

type Holder = {
  state: State; listener: Listener; stop: AbortController; release?: () => void;
  notify: Set<() => void>; owner: () => void; refresh: ReturnType<typeof setInterval>;
};
const holders = new Map<string, Holder>();

export default Plugin.define({
  id: "crosstalk",
  async setup(ctx) {
    const guard = new Guard(ctx.options.wakeTools === "normal");
    const auth = new Auth(ctx, () => guard.busy.size > 0);
    const lifetime = new AbortController();
    let holder: Holder | undefined;
    let status = "signed out";
    await guard.install(ctx);
    await auth.install();

    const current = () => {
      if (!holder || holder.stop.signal.aborted) throw Error("Sign in to CrossTalk");
      if (!holder.release) throw Error("Manage wakes in the active OpenCode process");
      return holder.state;
    };
    const rpc = await ctx.rpc.register(sidebar, {
      async snapshot({ sessionID }) {
        if (!holder || holder.stop.signal.aborted) return { status, paused: false, invites: 0, rooms: [] };
        return holder.state.snapshot(sessionID);
      },
      async signIn() {
        try {
          await auth.signIn();
          return "Finish in your browser. On remote hosts use /mcps.";
        } catch { return "Use /mcps to sign in to CrossTalk."; }
      },
      async signOut() {
        return "Open https://crosstalkmcp.com/account/apps and choose Disconnect for OpenCode. This revokes access. OpenCode may still store the old login.";
      },
      async setPaused({ paused }) {
        const s = current();
        s.data.paused = paused;
        await s.save();
        s.changed();
        return {};
      },
      async linkRoom({ sessionID, roomID, wake }) {
        await current().link(roomID, sessionID, wake);
        holder?.listener.schedule();
        return {};
      }
    });
    const changed = () => { void rpc.events.emit("changed", {}).catch(() => {}); };

    async function detach(clear: boolean) {
      const old = holder;
      holder = undefined;
      if (!old) return;
      old.notify.delete(changed);
      if (old.owner !== changed || old.stop.signal.aborted) return;
      old.stop.abort();
      old.state.changed();
      clearInterval(old.refresh);
      const id = old.state.account;
      if (clear) auth.forget(id);
      try { if (clear && old.release) await old.state.clear(); }
      finally { holders.delete(id); old.release?.(); }
    }

    async function reconcile() {
      let id;
      try { id = (await auth.read()).id; }
      catch (error) {
        status = error instanceof SignedOut ? error.message : "reconnecting";
        await detach(status === "signed out");
        changed();
        return;
      }
      if (holder?.state.account === id && !holder.stop.signal.aborted &&
          holder.release && holder.state.status !== "signed out") return;
      await detach(holder !== undefined && holder.state.account !== id);
      if (lifetime.signal.aborted) return;
      const shared = holders.get(id);
      if (shared) {
        holder = shared;
        shared.notify.add(changed);
        changed();
        return;
      }
      const stop = new AbortController();
      const notify = new Set([changed]);
      const state = new State(ctx, id, guard, () => notify.forEach(fn => fn()), stop.signal);
      const listener = new Listener(state, auth);
      const release = claim(id);
      // An unattached seat gets no event when another client creates a room.
      const refresh = setInterval(() => listener.periodic(), 30000);
      holder = { state, listener, release, notify, stop, refresh, owner: changed };
      holders.set(id, holder);
      await state.load();
      if (release) void listener.run().catch(() => { state.status = "reconnecting"; changed(); });
      else {
        state.status = "passive";
        listener.schedule();
      }
      changed();
    }
    let queue = Promise.resolve();
    function check() {
      queue = queue.then(reconcile).catch(() => { status = "reconnecting"; changed(); });
    }

    await ctx.tool.hook("execute.after", async event => {
      if (!holder?.release || event.status !== "completed") return;
      const tool = /^crosstalk[._](.+)$/.exec(event.tool)?.[1] ??
        (event.info?.options?.namespace === "crosstalk" ? event.info.name : undefined);
      if (!tool) return;
      holder.listener.schedule();
      if (["register_chat","get_rooms_for_chat","create_room","join_room","send_message","get_room"].includes(tool))
        await holder.state.learn(tool, event.sessionID, event.input, event.result).catch(() => {});
    });
    await ctx.session.hook("prompt", ({ sessionID, metadata }) => {
      guard.observe(sessionID, "", metadata);
    });
    // The latest user input also covers a queued wake delivered after another turn went idle.
    await ctx.session.hook("context", ({ sessionID, messages }) => {
      const last = messages.findLast(m => m.role === "user");
      if (last) guard.observe(sessionID, JSON.stringify(last.content), last.metadata);
    });
    async function watch() {
      for await (const event of ctx.event.subscribe({ signal: lifetime.signal, types: [
        "credential.updated", "credential.switched", "mcp.status.changed", "session.status",
        "session.idle", "session.inbox.enqueued", "session.deleted", "mcp.resources.changed", "experimental.mcp.event"
      ] })) {
        if (event.type === "mcp.resources.changed" || event.type === "experimental.mcp.event") {
          if (event.data.server === "crosstalk") holder?.listener.schedule();
        } else if (event.type === "session.inbox.enqueued") {
          const item = event.data.item;
          if (item.type === "synthetic") guard.observe(event.data.sessionID, item.payload.text, item.payload.metadata);
        } else if (event.type === "session.idle" || event.type === "session.deleted" || event.type === "session.status") {
          const id = event.data.sessionID;
          if (event.type === "session.status" && event.data.status.type !== "idle") guard.busy.add(id);
          else guard.idle(id);
          if (event.type === "session.deleted" && holder?.release) {
            const s = holder.state;
            for (const [room, link] of Object.entries(s.data.links)) if (link.sessionID === id) delete s.data.links[room];
            void s.save().catch(() => {});
            s.changed();
          }
        } else if (!object(event.data).server || object(event.data).server === "crosstalk") check();
      }
    }
    void watch().catch(() => {});
    const timer = setInterval(check, 30000);
    check();
    return async () => {
      lifetime.abort();
      clearInterval(timer);
      await queue;
      await detach(false);
    };
  }
});
