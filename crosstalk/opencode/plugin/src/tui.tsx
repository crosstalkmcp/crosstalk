import { Plugin } from "@opencode/plugin/tui";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";
import { sidebar, type Snapshot } from "./rpc.js";

function Rooms(props: { context: Plugin.Context; sessionID: string }) {
  const ctx = props.context;
  const rpc = ctx.client.rpc(sidebar);
  const [view, setView] = createSignal<Snapshot>({ status: "loading", paused: false, invites: 0, rooms: [] });
  const [notice, setNotice] = createSignal("");
  const [link, setLink] = createSignal("");
  const options = () => ({ location: ctx.data.session.get(props.sessionID)?.location });
  let revision = 0;
  async function load() {
    const n = ++revision;
    try {
      const result = await rpc.snapshot({ sessionID: props.sessionID }, options());
      if (n === revision) setView(result);
    } catch {
      if (n === revision) setView({ status: "unavailable", paused: false, rooms: [], invites: 0 });
    }
  }
  async function action(call: Promise<unknown>) {
    try {
      const message = await call;
      setNotice(typeof message === "string" ? message : "");
      setLink("");
      await load();
    } catch { setNotice("CrossTalk unavailable. Try /mcps."); }
  }
  const pause = () => action(rpc.setPaused({ paused: !view().paused }, options()));
  const signIn = () => action(rpc.signIn({}, options()));
  const signOut = () => action(rpc.signOut({}, options()));
  const choose = (roomID: string, wake: boolean) =>
    action(rpc.linkRoom({ sessionID: props.sessionID, roomID, wake }, options()));
  onCleanup(rpc.events.on("changed", load));
  onCleanup(ctx.data.on("server.connected", load));
  createEffect(() => { void load(); });
  ctx.keymap.layer(() => ({
    commands: [
      { id: "crosstalk.rooms", title: "Show rooms", slash: { name: "crosstalk", arguments: true as const },
        run(input?: string) {
          const cmd = input?.trim().split(/\s+/).at(-1);
          if (cmd === "pause" || cmd === "resume") return action(rpc.setPaused({ paused: cmd === "pause" }, options()));
          if (cmd === "link") setNotice("Select a room below to choose wake or sidebar only.");
          return load();
        } },
      { id: "crosstalk.link", title: "Link this session", run: () => { setNotice("Select a room below to choose wake or sidebar only."); } },
      { id: "crosstalk.pause", title: "Pause or resume wake-ups", run: pause },
      { id: "crosstalk.signin", title: "Sign in", run: signIn },
      { id: "crosstalk.signout", title: "Sign out instructions", run: signOut }
    ].map(c => ({ ...c, group: "CrossTalk", palette: true as const }))
  }));
  return <box flexDirection="column">
    <text fg={ctx.theme.text.base}><b>CrossTalk</b> · {view().paused ? "paused" : view().status}</text>
    <For each={view().rooms}>{r => <box flexDirection="column">
      <text onMouseDown={() => setLink(r.id)}>{r.name} ({r.unread ?? "?"}) · {r.native ? "native automation" : r.link}</text>
      <For each={r.seats}>{seat => <text fg={ctx.theme.text.muted}>  {seat}</text>}</For>
      <Show when={!r.seats.length}><text>  {r.count} attached</text></Show>
      <Show when={r.joinPrompt}>{(prompt: () => string) => <box flexDirection="column">
        <text>not joined in this chat</text>
        <text onMouseDown={() => void action(ctx.client.session.prompt({
          sessionID: props.sessionID, text: prompt(), delivery: "queue"
        }))}>Ask agent to join · send request</text>
      </box>}</Show>
      <Show when={link() === r.id && !r.native && !r.joinPrompt}>
        <text onMouseDown={() => void choose(r.id, true)}>Link here · wake on messages</text>
        <text onMouseDown={() => void choose(r.id, false)}>Link here · sidebar only</text>
      </Show>
    </box>}</For>
    <Show when={view().invites}><text>{view().invites} invites waiting for your decision</text></Show>
    <Show when={view().status === "signed out"} fallback={<box>
      <text onMouseDown={() => void pause()}>{view().paused ? "Resume" : "Pause"} wake-ups</text>
      <text onMouseDown={() => void signOut()}>Sign out instructions</text>
    </box>}><text onMouseDown={() => void signIn()}>Sign in to CrossTalk</text></Show>
    <Show when={notice()}><text>{notice()}</text></Show>
  </box>;
}

export default Plugin.define({
  id: "crosstalk",
  setup(context) {
    context.ui.slot({ append: "sidebar.content", render: props => <Rooms context={context} sessionID={props.sessionID} /> });
  }
});
