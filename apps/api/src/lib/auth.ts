import type { Role } from "@sparkytalk/shared";
import { and, eq, gt } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { db } from "../db/client";
import { employees, sessions } from "../db/schema";
import { hashPassword, hashToken, newSessionToken, verifyPassword } from "./password";

export interface AuthUser {
  id: string;
  companyId: string;
  name: string;
  role: Role;
}

export type AppEnv = { Variables: { user: AuthUser; sessionId: string } };

const SESSION_DAYS = 30;

/**
 * Username + password login (temporary, until a real auth provider is chosen — CLAUDE.md).
 * Returns null on a wrong username or password, without saying which.
 */
export async function login(
  username: string,
  password: string,
): Promise<{ token: string; user: AuthUser } | null> {
  const [row] = await db
    .select()
    .from(employees)
    .where(eq(employees.username, username.trim().toLowerCase()))
    .limit(1);
  // Hash anyway when the user is unknown, so timing doesn't reveal which usernames exist.
  const ok = row?.active && row.passwordHash
    ? await verifyPassword(password, row.passwordHash)
    : (await hashPassword(password), false);
  if (!row || !ok) return null;

  const token = newSessionToken();
  await db.insert(sessions).values({
    tokenHash: hashToken(token),
    employeeId: row.id,
    expiresAt: new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000),
  });
  return { token, user: { id: row.id, companyId: row.companyId, name: row.name, role: row.role } };
}

/** Requires `Authorization: Bearer <token>` from a live session. */
export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) return c.json({ error: "unauthenticated" }, 401);
  const [row] = await db
    .select({
      sessionId: sessions.id,
      id: employees.id,
      companyId: employees.companyId,
      name: employees.name,
      role: employees.role,
    })
    .from(sessions)
    .innerJoin(employees, eq(sessions.employeeId, employees.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date()), eq(employees.active, true)))
    .limit(1);
  if (!row) return c.json({ error: "unauthenticated" }, 401);
  const { sessionId, ...user } = row;
  c.set("user", user);
  c.set("sessionId", sessionId);
  await next();
});

export function isManager(user: AuthUser): boolean {
  return user.role === "owner" || user.role === "admin";
}

export const requireManager = createMiddleware<AppEnv>(async (c, next) => {
  if (!isManager(c.get("user"))) return c.json({ error: "forbidden" }, 403);
  await next();
});
