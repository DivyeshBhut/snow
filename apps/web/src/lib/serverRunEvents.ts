import { z } from "zod";

export const runEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("stdout"), data: z.string() }),
  z.object({ type: z.literal("stderr"), data: z.string() }),
  z.object({
    type: z.literal("exit"),
    code: z.number(),
    signal: z.string().nullable(),
  }),
  z.object({ type: z.literal("error"), message: z.string() }),
]);

export type RunEvent = z.infer<typeof runEventSchema>;

export function parseRunEvent(line: string): RunEvent {
  const parsed: unknown = JSON.parse(line);
  return runEventSchema.parse(parsed);
}
