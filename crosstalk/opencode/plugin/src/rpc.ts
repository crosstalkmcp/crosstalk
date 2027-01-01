import { z } from "zod";

const empty = z.strictObject({});
const sessionID = z.string().startsWith("ses_").max(256);
const room = z.object({
  id: z.string(), name: z.string(), unread: z.number().nullable(),
  seats: z.array(z.string()), count: z.number(), native: z.boolean(),
  joinPrompt: z.string().nullable(),
  link: z.enum(["wake", "sidebar", "other", "none"])
});
export const snapshot = z.object({
  status: z.string(), paused: z.boolean(), rooms: z.array(room), invites: z.number()
});
export type Snapshot = z.infer<typeof snapshot>;
export const sidebar = {
  id: "crosstalk.sidebar",
  methods: {
    snapshot: { input: z.strictObject({ sessionID: sessionID.optional() }), output: snapshot },
    signIn: { input: empty, output: z.string() },
    signOut: { input: empty, output: z.string() },
    setPaused: { input: z.strictObject({ paused: z.boolean() }), output: empty },
    linkRoom: { input: z.strictObject({ sessionID, roomID: z.string().min(1), wake: z.boolean() }), output: empty }
  },
  events: { changed: { schema: empty } }
} as const;
