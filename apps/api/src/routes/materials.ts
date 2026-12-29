import { zValidator } from "@hono/zod-validator";
import { CreateMaterialInput, UpdateMaterialInput } from "@sparkytalk/shared";
import { and, asc, eq, ne, sql } from "drizzle-orm";
import { Hono } from "hono";
import { db } from "../db/client";
import { materials } from "../db/schema";
import { requireManager, type AppEnv } from "../lib/auth";
import { idParam, isUniqueViolation } from "../lib/http";
import { addMaterial } from "../lib/materials";

const sameName = (companyId: string, name: string, unit: string) =>
  and(eq(materials.companyId, companyId), eq(sql`lower(${materials.name})`, name.toLowerCase()), eq(materials.unit, unit));

/** The company's list of materials. What goes to which site is under /v1/sites/:id/materials. */
export const materialRoutes = new Hono<AppEnv>()
  .get("/", async (c) =>
    c.json(
      await db
        .select({ id: materials.id, name: materials.name, unit: materials.unit, active: materials.active })
        .from(materials)
        .where(eq(materials.companyId, c.get("user").companyId))
        .orderBy(asc(materials.sortOrder), asc(materials.createdAt)),
    ),
  )
  .post("/", requireManager, zValidator("json", CreateMaterialInput), async (c) => {
    const { companyId } = c.get("user");
    const { name, unit } = c.req.valid("json");
    const [same] = await db.select({ id: materials.id }).from(materials).where(sameName(companyId, name, unit));
    if (same) return c.json({ error: "material_exists" }, 409);
    try {
      return c.json(await addMaterial(db, companyId, name, unit), 201);
    } catch (err) {
      if (isUniqueViolation(err)) return c.json({ error: "material_exists" }, 409);
      throw err;
    }
  })
  .patch("/:id", requireManager, idParam, zValidator("json", UpdateMaterialInput), async (c) => {
    const { companyId } = c.get("user");
    const { name, active } = c.req.valid("json");
    const mine = and(eq(materials.id, c.req.valid("param").id), eq(materials.companyId, companyId));
    const [material] = await db.select().from(materials).where(mine);
    if (!material) return c.json({ error: "not_found" }, 404);
    if (name) {
      const [same] = await db
        .select({ id: materials.id })
        .from(materials)
        .where(and(sameName(companyId, name, material.unit), ne(materials.id, material.id)));
      if (same) return c.json({ error: "material_exists" }, 409);
    }
    if (name !== undefined || active !== undefined) await db.update(materials).set({ name, active }).where(mine);
    return c.json({ ok: true });
  });
