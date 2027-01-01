/* eslint-disable @typescript-eslint/no-require-imports */
import type { Snapshot } from "../dist/rpc.js";

const plugin = require("@opencode/plugin");
const ui = require("@opencode/ui");

module.exports = plugin.defineWindow(ctx => {
  const Server = ctx.GetService("Server");
  const Sessions = ctx.GetService("Sessions");
  const Composer = ctx.GetService("Composer");
  let snapshot: Snapshot | undefined;
  let notice = "";
  let generation = 0;
  let route = "";
  let reload = () => {};
  const slot = ctx.AddSlot({
    id: "rooms", at: "sidebar.section",
    render(_view, { server, directory }) {
      const session = Sessions.Routed();
      const sessionID = session && (!server || session.serverId === server) &&
        (!directory || session.directory === directory) ? session.id : undefined;
      const key = JSON.stringify([server, directory, sessionID]);
      async function call<T>(method: string, input: object) {
        const response = await Server.RpcAsync<T | { output: T }>("crosstalk.sidebar", method, input, { server, directory });
        if (!response.ok || response.json === undefined) throw Error();
        const body = response.json;
        return body && typeof body === "object" && "output" in body ? body.output : body as T;
      }
      reload = async () => {
        const n = ++generation;
        try {
          const next = await call<Snapshot>("snapshot", { sessionID });
          if (n !== generation) return;
          snapshot = next;
          if (notice === "CrossTalk unavailable") notice = "";
        } catch {
          if (n !== generation) return;
          snapshot = undefined;
          notice = "CrossTalk unavailable";
        }
        slot.Refresh();
      };
      if (route !== key) {
        route = key;
        snapshot = undefined;
        notice = "";
        reload();
      }
      const button = (text: string, method: string, input: object = {}) =>
        ui.button({ text, onPress: async () => {
          try {
            const result = await call(method, input);
            if (route !== key) return;
            notice = typeof result === "string" ? result : "";
            reload();
          } catch { notice = "CrossTalk unavailable"; slot.Refresh(); }
        } });
      if (!snapshot) return ui.text(notice || "CrossTalk · loading");
      return ui.col({ gap: 6 }, [
        ui.text("CrossTalk · " + (snapshot.paused ? "paused" : snapshot.status)),
        ...snapshot.rooms.map(r => ui.col({ gap: 3 }, [
          ui.text(r.name + " (" + (r.unread ?? "?") + ")"),
          ...r.seats.map(s => ui.text(s)),
          !r.seats.length && ui.text(r.count + " attached"),
          r.native && ui.text("Native automation"),
          r.joinPrompt && ui.text("not joined in this chat"),
          ...(r.joinPrompt ? [ui.button({
            text: "Draft join request", disabled: !sessionID || !Composer.Active(),
            onPress: () => {
              if (!sessionID || Sessions.Routed()?.id !== sessionID || !Composer.Active() || !r.joinPrompt) return;
              Composer.InsertText((Composer.Text() ? "\n" : "") + r.joinPrompt);
              Composer.Focus();
            }
          })] : !r.native && sessionID ? [
            button("Wake here", "linkRoom", { sessionID, roomID: r.id, wake: true }),
            button("Sidebar only", "linkRoom", { sessionID, roomID: r.id, wake: false })
          ] : [])
        ])),
        !!snapshot.invites && ui.text(snapshot.invites + " invites waiting for your decision"),
        ...(snapshot.status === "signed out" ? [button("Sign in to CrossTalk", "signIn")] : [
          button(snapshot.paused ? "Resume wake-ups" : "Pause wake-ups", "setPaused", { paused: !snapshot.paused }),
          button("Sign out instructions", "signOut")
        ]),
        ui.text(notice, { wrap: true })
      ]);
    }
  });
  Sessions.RoutedChanged.Connect(() => slot.Refresh());
  Server.OnEvent("rpc.crosstalk.sidebar.changed").Connect(() => reload());
  Server.Connected.Connect(() => reload());
});
