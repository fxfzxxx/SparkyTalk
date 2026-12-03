import { zValidator } from "@hono/zod-validator";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { db } from "../db/client";
import { sessions } from "../db/schema";
import { login, requireUser, type AppEnv } from "../lib/auth";

const LoginInput = z.object({
  username: z.string().min(1).max(100),
  password: z.string().min(1).max(200),
});

/** Slow down password guessing: at most MAX_FAILURES per username per window (per API instance). */
const MAX_FAILURES = 10;
const WINDOW_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; since: number }>();

function blocked(username: string): boolean {
  const f = failures.get(username);
  if (!f) return false;
  if (Date.now() - f.since > WINDOW_MS) {
    failures.delete(username);
    return false;
  }
  return f.count >= MAX_FAILURES;
}

function recordFailure(username: string) {
  const f = failures.get(username);
  if (!f || Date.now() - f.since > WINDOW_MS) failures.set(username, { count: 1, since: Date.now() });
  else f.count++;
}

export const authRoutes = new Hono<AppEnv>()
  .post("/login", zValidator("json", LoginInput), async (c) => {
    const { username, password } = c.req.valid("json");
    const key = username.trim().toLowerCase();
    if (blocked(key)) return c.json({ error: "too_many_attempts" }, 429);
    const result = await login(key, password);
    if (!result) {
      recordFailure(key);
      return c.json({ error: "invalid_credentials" }, 401);
    }
    failures.delete(key);
    return c.json(result);
  })
  .post("/logout", requireUser, async (c) => {
    await db.delete(sessions).where(eq(sessions.id, c.get("sessionId")));
    return c.json({ ok: true });
  });
