import { zValidator } from "@hono/zod-validator";
import { z } from "zod";

/** Validates the :id path parameter, so a malformed id is a 400 instead of a database error. */
export const idParam = zValidator("param", z.object({ id: z.string().uuid() }));

/** True when a database error is a unique-constraint violation (drizzle wraps the driver error). */
export function isUniqueViolation(err: unknown): boolean {
  for (let e = err; e && typeof e === "object"; e = (e as { cause?: unknown }).cause) {
    if ((e as { code?: unknown }).code === "23505") return true;
  }
  return false;
}
