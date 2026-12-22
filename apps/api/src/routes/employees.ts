import { zValidator } from "@hono/zod-validator";
import { CreateEmployeeInput, SetLoginInput, UpdateEmployeeInput } from "@sparkytalk/shared";
import { and, asc, eq, ne } from "drizzle-orm";
import { Hono } from "hono";
import { db } from "../db/client";
import { employees, sessions } from "../db/schema";
import { isManager, requireManager, type AppEnv, type AuthUser } from "../lib/auth";
import { idParam, isUniqueViolation } from "../lib/http";
import { hashPassword } from "../lib/password";

/** The employee, if in the caller's company and not an owner the caller may not touch. */
async function editable(user: AuthUser, id: string) {
  const [row] = await db
    .select({ id: employees.id, role: employees.role, active: employees.active })
    .from(employees)
    .where(and(eq(employees.id, id), eq(employees.companyId, user.companyId)));
  if (!row) return { error: "not_found", status: 404 } as const;
  if (row.role === "owner" && user.role !== "owner") {
    return { error: "owner_only", status: 403 } as const;
  }
  return { row };
}

export const employeeRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const user = c.get("user");
    const rows = await db
      .select({
        id: employees.id,
        name: employees.name,
        aliases: employees.aliases,
        role: employees.role,
        phone: employees.phone,
        active: employees.active,
        // Login names are only for the people who manage them.
        ...(isManager(user) ? { username: employees.username } : {}),
      })
      .from(employees)
      .where(eq(employees.companyId, user.companyId))
      .orderBy(asc(employees.name));
    return c.json(rows);
  })
  .post("/", requireManager, zValidator("json", CreateEmployeeInput), async (c) => {
    const input = c.req.valid("json");
    if (input.role === "owner" && c.get("user").role !== "owner") {
      return c.json({ error: "owner_only" }, 403);
    }
    const [row] = await db
      .insert(employees)
      .values({ ...input, companyId: c.get("user").companyId })
      .returning({ id: employees.id });
    return c.json(row!, 201);
  })
  .patch("/:id", requireManager, idParam, zValidator("json", UpdateEmployeeInput), async (c) => {
    const user = c.get("user");
    const input = c.req.valid("json");
    const target = await editable(user, c.req.valid("param").id);
    if (!target.row) return c.json({ error: target.error }, target.status);
    const { row } = target;
    if (input.role === "owner" && user.role !== "owner") return c.json({ error: "owner_only" }, 403);
    // Nobody can lock themselves out, which also means a company always keeps an owner.
    if (
      row.id === user.id &&
      (input.active === false || (input.role !== undefined && input.role !== row.role))
    ) {
      return c.json({ error: "cannot_change_self" }, 422);
    }
    if (!Object.values(input).some((v) => v !== undefined)) return c.json({ ok: true });
    await db.transaction(async (tx) => {
      await tx.update(employees).set(input).where(eq(employees.id, row.id));
      if (input.active === false) await tx.delete(sessions).where(eq(sessions.employeeId, row.id));
    });
    return c.json({ ok: true });
  })
  /** Give an employee a login or change it. Signs them out everywhere except this session. */
  .put("/:id/login", requireManager, idParam, zValidator("json", SetLoginInput), async (c) => {
    const user = c.get("user");
    const { username, password } = c.req.valid("json");
    const target = await editable(user, c.req.valid("param").id);
    if (!target.row) return c.json({ error: target.error }, target.status);
    const { row } = target;
    if (!row.active) return c.json({ error: "employee_inactive" }, 422);
    const passwordHash = await hashPassword(password);
    try {
      await db.transaction(async (tx) => {
        await tx.update(employees).set({ username, passwordHash }).where(eq(employees.id, row.id));
        await tx
          .delete(sessions)
          .where(and(eq(sessions.employeeId, row.id), ne(sessions.id, c.get("sessionId"))));
      });
    } catch (err) {
      if (isUniqueViolation(err)) return c.json({ error: "username_taken" }, 409);
      throw err;
    }
    return c.json({ ok: true });
  });
