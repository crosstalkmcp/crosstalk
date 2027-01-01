import type { Plugin } from "@opencode/plugin";

export class Guard {
  readonly wakes = new Set<string>();
  readonly busy = new Set<string>();
  constructor(private normal = false) {}

  evaluate(input: { sessionID: string; action: string; effect: "allow" | "deny" | "ask" }) {
    if (input.effect === "deny") return;
    if (!this.wakes.has(input.sessionID)) {
      if (/^(?:crosstalk[._])?accept_invit(?:e|ation)$/.test(input.action)) input.effect = "ask";
      return;
    }
    if (/(?:^|[._])(?:accept_invite|accept_invitation|delete_room|destroy_room|remove_room)$/.test(input.action))
      input.effect = "deny";
    else if (!this.normal && !/^(?:crosstalk[._]|(?:read|glob|grep)$)/.test(input.action))
      input.effect = "ask";
  }

  observe(session: string, text: string, metadata?: Record<string, unknown>) {
    const automation = metadata?.automation as { trigger?: string } | undefined;
    if (automation?.trigger === "event" || metadata?.crosstalk || /External MCP event/i.test(text + JSON.stringify(metadata ?? {})))
      this.wakes.add(session);
    else this.wakes.delete(session);
  }

  idle(session: string) {
    this.wakes.delete(session);
    this.busy.delete(session);
  }

  install(ctx: Plugin.Context) {
    return ctx.permission.hook("evaluate", input => this.evaluate(input));
  }
}
