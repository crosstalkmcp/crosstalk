import { delay as wait, uri, RetryLater, SignedOut, type Auth } from "./auth.js";
import { object, output, type State } from "./state.js";

const name = "crosstalk.message";
type Row = Record<string, unknown>;

export async function* frames(response: Response) {
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    yield object(await response.json());
    return;
  }
  if (!response.body) throw Error("Empty stream");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += value ?? "";
      const chunks = buffer.split(/\r?\n\r?\n/);
      buffer = chunks.pop()!;
      if (buffer.length > 1048576) throw Error("Oversized notification");
      for (const chunk of chunks) {
        const data = chunk.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5)).join("\n");
        if (data) yield object(JSON.parse(data));
      }
      if (done) return;
    }
  } finally { await reader.cancel().catch(() => {}); }
}

export class Listener {
  private timer?: ReturnType<typeof setTimeout>;
  private refreshing?: Promise<void>;
  private failures = 0;
  private probe = 0;
  private delivery?: string[];
  private nextPoll = 0;
  private refreshed = false;
  private resource = true;
  private lastRefresh = 0;
  periodic() {
    // Older relays need several metered tool calls. Keep their five-minute cadence.
    if (this.resource || Date.now() - this.lastRefresh >= 300000) this.schedule();
  }
  constructor(readonly state: State, private auth: Auth) {
    state.signal.addEventListener("abort", () => clearTimeout(this.timer), { once: true });
  }
  private status(value: string) {
    this.state.status = value;
    this.state.changed();
  }
  private async request(method: string, params: Row) {
    const { account, signal } = this.state;
    const response = await this.auth.post(account, method, params, AbortSignal.any([signal, AbortSignal.timeout(30000)]));
    for await (const frame of frames(response)) {
      if (frame.error && method === "resources/read" && [-32601, -32602, -32002].includes(Number(object(frame.error).code)))
        return {};
      if (frame.error) throw Error("MCP error");
      if (frame.result) return object(frame.result);
    }
    throw Error("Missing result");
  }
  private async tool(name: string, args: Row = {}) {
    const result = await this.request("tools/call", { name, arguments: args });
    if (result.isError) throw Error("Metadata unavailable");
    return output(result);
  }
  private async pages(key: "rooms" | "invites") {
    const rows: unknown[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.tool("list_" + key, cursor ? { cursor } : {});
      const items = page[key];
      if (!Array.isArray(items)) throw Error("Invalid page");
      rows.push(...items);
      cursor = typeof page.next_cursor === "string" ? page.next_cursor : undefined;
    } while (cursor);
    return rows;
  }
  private async sidebar() {
    const s = this.state;
    let rows: unknown[] | undefined;
    if (this.resource) {
      const { contents } = await this.request("resources/read", { uri });
      const first = Array.isArray(contents) ? object(contents[0]) : undefined;
      if (first?.uri === uri && typeof first.text === "string") {
        const data = object(JSON.parse(first.text));
        if (Array.isArray(data.rooms) && typeof data.invites === "number") {
          rows = data.rooms;
          s.invites = data.invites;
        }
      }
      this.resource = !!rows;
    }
    if (!rows) {
      rows = await this.pages("rooms");
      s.invites = (await this.pages("invites")).length;
    }
    const ids = new Set(rows.map(row => s.merge(row)));
    s.unattached.clear();
    for (const [id, room] of s.rooms) {
      if (!ids.has(id)) s.rooms.delete(id);
      else if (this.resource && room.seats?.every(seat => seat.is_own_seat === false)) s.unattached.add(id);
    }
    this.lastRefresh = Date.now();
    await s.automations();
    s.changed();
    if (this.resource) return;
    for (const chat_id of new Set(Object.values(s.data.links).map(l => l.chat))) {
      const { rooms } = await this.tool("get_rooms_for_chat", { chat_id });
      if (Array.isArray(rooms)) for (const r of rooms) s.merge(r);
    }
    s.changed();
  }
  refresh() {
    return this.refreshing ??= this.sidebar().finally(() => { this.refreshing = undefined; });
  }
  schedule() {
    if (this.timer || this.state.signal.aborted) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      // A mutation during an older read must get its own follow-up snapshot.
      if (this.refreshing) this.schedule();
      else void this.refresh().catch(() => {});
    }, 2000);
  }
  private async inbox() {
    const s = this.state;
    for (const [room_id, link] of Object.entries(s.data.links)) {
      if (!s.rooms.has(room_id)) continue;
      const room = s.rooms.get(room_id)!;
      const result = this.resource && room.unread_count !== undefined
        ? { has_new: room.unread_count > 0 }
        : await this.tool("check_inbox", { room_id, chat_id: link.chat, has_new_only: true });
      if (result.has_new === true) {
        const unread = room.unread_count;
        await s.receive({ room_id, message_id: room_id + ":" + room.last_seq });
        room.unread_count = Math.max(1, unread ?? 0);
      } else if (result.has_new === false) room.unread_count = 0;
    }
    s.changed();
  }
  private async checkpoint(row: Row) {
    if (row.truncated || row.cursor === null) {
      await this.refresh();
      await this.inbox();
    }
    if (typeof row.cursor === "string") {
      this.state.data.cursor = row.cursor;
      await this.state.save();
    }
  }
  private async event(row: Row) {
    if (row.name !== name) return;
    this.schedule();
    await this.state.receive(row.data);
  }
  private params() { return { name, arguments: {}, cursor: this.state.data.cursor }; }

  async stream() {
    const watchdog = new AbortController();
    const signal = AbortSignal.any([this.state.signal, watchdog.signal]);
    let interval = 30000;
    let timer: ReturnType<typeof setTimeout>;
    const pulse = () => {
      clearTimeout(timer);
      timer = setTimeout(() => watchdog.abort(), interval * 3);
    };
    pulse();
    try {
      const response = await this.auth.post(this.state.account, "events/stream", this.params(), signal);
      for await (const frame of frames(response)) {
        const row = object(frame.params);
        const result = object(frame.result);
        if (result.resultType === "complete") {
          await this.checkpoint(result);
          this.failures = 0;
          return;
        }
        if (frame.error) break;
        switch (frame.method) {
          case "notifications/events/active":
            if (typeof row.heartbeatMs === "number" && row.heartbeatMs > 0) interval = row.heartbeatMs;
            this.status("live");
            break;
          case "notifications/events/event": await this.event(row); break;
          case "notifications/events/heartbeat": this.failures = 0; break;
          case "notifications/events/error":
          case "notifications/events/terminated": throw Error("Stream ended");
          default: continue;
        }
        pulse();
        await this.checkpoint(row);
      }
      throw Error("Unexpected close");
    } finally { clearTimeout(timer!); watchdog.abort(); }
  }

  async step() {
    if (!this.delivery || Date.now() >= this.probe) {
      let cursor: string | undefined;
      this.delivery = [];
      do {
        const page = await this.request("events/list", cursor ? { cursor } : {});
        const event = Array.isArray(page.events) && page.events.find(e => e.name === name);
        if (Array.isArray(event?.delivery)) {
          this.delivery = event.delivery;
          break;
        }
        cursor = typeof page.nextCursor === "string" ? page.nextCursor : undefined;
      } while (cursor);
      this.probe = Date.now() + 300000;
      this.failures = 0;
    }
    const pushing = this.delivery?.includes("push") && this.failures < 3;
    if (!this.refreshed || pushing || !this.delivery?.includes("poll")) {
      await this.refresh();
      this.refreshed = true;
    }
    if (pushing) {
      await this.stream();
      return 250;
    }
    this.status("polling");
    if (Date.now() < this.nextPoll) return this.nextPoll - Date.now();
    if (!this.delivery?.includes("poll")) {
      await this.inbox();
      return 300000;
    }
    const result = await this.request("events/poll", this.params());
    if (!Array.isArray(result.events)) throw Error("Invalid poll");
    for (const event of result.events) await this.event(object(event));
    await this.checkpoint(result);
    const delay = Math.max(1000, Number(result.nextPollMs) || 3000);
    this.nextPoll = Date.now() + delay;
    return Math.min(delay, Math.max(1, this.probe - Date.now()));
  }

  async run() {
    const { signal } = this.state;
    let errors = 0;
    while (!signal.aborted) {
      let delay;
      try {
        delay = await this.step();
        errors = 0;
      } catch (e) {
        if (signal.aborted) return;
        if (e instanceof SignedOut) { this.status(e.message); return; }
        this.refreshed = false;
        this.status("reconnecting");
        if (e instanceof RetryLater) delay = e.ms;
        else {
          this.failures++;
          delay = Math.min(30000, 1000 * 2 ** errors++) * (1 + Math.random() / 4);
        }
      }
      await wait(delay, signal);
    }
  }
}
