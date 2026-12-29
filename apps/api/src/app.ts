import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { db } from "./db/client";
import { companies } from "./db/schema";
import { requireUser, type AppEnv } from "./lib/auth";
import { aiRoutes } from "./routes/ai";
import { authRoutes } from "./routes/auth";
import { employeeRoutes } from "./routes/employees";
import { countTaskRoutes } from "./routes/count-tasks";
import { inventoryRoutes, stockPlaceRoutes } from "./routes/inventory";
import { materialRoutes } from "./routes/materials";
import { reportRoutes } from "./routes/reports";
import { scheduleRoutes } from "./routes/schedule";
import { siteRoutes } from "./routes/sites";
import { visitRoutes } from "./routes/visits";

const origins = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

export const app = new Hono<AppEnv>()
  .use(logger())
  .use(cors({ origin: origins, allowHeaders: ["content-type", "authorization"] }))
  .get("/health", (c) => c.json({ ok: true }))
  .route("/auth", authRoutes)
  .use("/v1/*", requireUser)
  .get("/v1/me", async (c) => {
    const user = c.get("user");
    const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, user.companyId));
    return c.json({ ...user, companyName: company?.name ?? "" });
  })
  .route("/v1/employees", employeeRoutes)
  .route("/v1/sites", siteRoutes)
  .route("/v1/schedule", scheduleRoutes)
  .route("/v1/visits", visitRoutes)
  .route("/v1/materials", materialRoutes)
  .route("/v1/inventory", inventoryRoutes)
  .route("/v1/stock-places", stockPlaceRoutes)
  .route("/v1/count-tasks", countTaskRoutes)
  .route("/v1/reports", reportRoutes)
  .route("/v1/ai", aiRoutes);

export type AppType = typeof app;
