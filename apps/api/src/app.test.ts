/**
 * API tests against a real (in-process) Postgres with the real migrations:
 * company isolation, permissions, and what ends up in the database.
 */
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { ProposedAction } from "@sparkytalk/shared";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { Db } from "./db/client";
import * as schema from "./db/schema";

const testDb = drizzle(new PGlite(), { schema });
vi.mock("./db/client", () => ({ db: testDb }));
vi.mock("hono/logger", () => ({ logger: () => (_c: unknown, next: () => Promise<void>) => next() }));

const { app } = await import("./app");
const { applyActions } = await import("./lib/actions");
const { hashPassword } = await import("./lib/password");
const { createSite } = await import("./lib/sites");
const db = testDb as unknown as Db;

const DATE = "2026-10-05";
type Person = { id: string; token: string; companyId: string };
let boss: Person, office: Person, worker: Person, otherBoss: Person;
let siteA: string, siteB: string, otherSite: string;

async function call(who: Person | null, method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: {
      "content-type": "application/json",
      ...(who ? { authorization: `Bearer ${who.token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, body: (await res.json()) as any };
}

async function signIn(username: string, password: string) {
  return call(null, "POST", "/auth/login", { username, password });
}

async function person(companyId: string, username: string, role: "owner" | "admin" | "worker") {
  const [row] = await db
    .insert(schema.employees)
    .values({ companyId, name: username, username, role, passwordHash: await hashPassword("password1") })
    .returning();
  const { body } = await signIn(username, "password1");
  return { id: row!.id, token: body.token as string, companyId };
}

const newSite = (companyId: string, displayName: string) =>
  db.transaction(async (tx) => {
    const site = await createSite(tx, companyId, {
      displayName,
      officialAddress: null,
      legalDescription: null,
      aliases: [],
      floorAreaM2: null,
      levels: [
        { name: "Ground", rooms: ["Kitchen", "Lounge"] },
        { name: "First", rooms: ["Master"] },
      ],
    });
    return site.id;
  });

const planned = async (employeeId: string, date = DATE) =>
  (
    await db
      .select()
      .from(schema.scheduleEntries)
      .where(
        and(
          eq(schema.scheduleEntries.employeeId, employeeId),
          eq(schema.scheduleEntries.date, date),
          eq(schema.scheduleEntries.status, "planned"),
        ),
      )
  )
    .map((e) => ({ siteId: e.siteId, period: e.period }))
    .sort((a, b) => a.period.localeCompare(b.period));

beforeAll(async () => {
  await migrate(testDb, { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) });
  const [a, b] = await db
    .insert(schema.companies)
    .values([{ name: "A" }, { name: "B" }])
    .returning();
  boss = await person(a!.id, "boss", "owner");
  office = await person(a!.id, "office", "admin");
  worker = await person(a!.id, "worker", "worker");
  otherBoss = await person(b!.id, "other", "owner");
  siteA = await newSite(a!.id, "151 Coast Rd");
  siteB = await newSite(a!.id, "22 Smith St");
  otherSite = await newSite(b!.id, "Elsewhere");
}, 60_000);

const entry = (over: object = {}) => ({
  employeeIds: [worker.id],
  dates: [DATE],
  siteId: siteA,
  stage: "rough_in",
  ...over,
});

describe("company isolation", () => {
  it("hides and protects another company's data", async () => {
    const sites = await call(otherBoss, "GET", "/v1/sites");
    expect(sites.body.map((s: any) => s.id)).toEqual([otherSite]);
    const { body: mine } = await call(boss, "GET", "/v1/sites");
    const a = mine.find((s: any) => s.id === siteA);
    const cell = { updates: [{ roomId: a.levels[0].rooms[0].id, stage: "rough_in", status: "done" }] };

    const attempts: [string, string, unknown?][] = [
      ["PATCH", `/v1/sites/${siteA}`, { displayName: "x" }],
      ["PUT", `/v1/sites/${siteA}/progress`, cell],
      ["PUT", `/v1/sites/${otherSite}/progress`, cell], // own site, someone else's room
      ["PATCH", `/v1/sites/${siteA}/items/${a.items[0].id}`, { status: "done" }],
      ["PATCH", `/v1/sites/${otherSite}/items/${a.items[0].id}`, { status: "done" }],
      ["POST", `/v1/sites/${siteA}/notes`, { note: "x" }],
      ["PATCH", `/v1/employees/${worker.id}`, { name: "x" }],
      ["PUT", `/v1/employees/${worker.id}/login`, { username: "hacked", password: "password1" }],
      ["POST", "/v1/schedule", entry()],
      ["POST", "/v1/schedule", entry({ siteId: otherSite })], // someone else's worker
    ];
    for (const [method, path, body] of attempts) {
      const res = await call(otherBoss, method, path, body);
      expect([404, 422], `${method} ${path}`).toContain(res.status);
    }

    await call(boss, "POST", "/v1/schedule", entry({ dates: ["2026-11-01"] }));
    const range = "/v1/schedule/range?from=2026-11-01&to=2026-11-01";
    expect((await call(otherBoss, "GET", range)).body.plan).toEqual([]);
    const [mineEntry] = (await call(boss, "GET", range)).body.plan;
    expect((await call(otherBoss, "DELETE", `/v1/schedule/${mineEntry.id}`)).status).toBe(404);
  });
});

describe("employees", () => {
  it("only lets managers manage, and only owners touch owners", async () => {
    const add = { name: "New", role: "worker" };
    expect((await call(worker, "POST", "/v1/employees", add)).status).toBe(403);
    expect((await call(office, "POST", "/v1/employees", { ...add, role: "owner" })).status).toBe(403);
    expect((await call(office, "PATCH", `/v1/employees/${boss.id}`, { name: "x" })).status).toBe(403);
    expect((await call(office, "PATCH", `/v1/employees/${office.id}`, { role: "owner" })).status).toBe(403);
    expect((await call(boss, "PATCH", `/v1/employees/${boss.id}`, { active: false })).status).toBe(422);
    const seen = (await call(worker, "GET", "/v1/employees")).body;
    expect(seen[0]).not.toHaveProperty("username");
    expect(JSON.stringify((await call(boss, "GET", "/v1/employees")).body)).not.toContain("scrypt");
  });

  it("adds, gives a login, and signs out on deactivation", async () => {
    const { body } = await call(boss, "POST", "/v1/employees", { name: "Mike", role: "worker" });
    const login = `/v1/employees/${body.id}/login`;
    expect((await call(boss, "PUT", login, { username: "boss", password: "longenough" })).status).toBe(409);
    expect((await call(boss, "PUT", login, { username: "mike", password: "short" })).status).toBe(400);
    expect((await call(boss, "PUT", login, { username: "Mike", password: "longenough" })).status).toBe(200);
    const session = await signIn("mike", "longenough");
    const mike = { id: body.id, token: session.body.token, companyId: boss.companyId };
    const meResponse = await call(mike, "GET", "/v1/me");
    expect(meResponse.status).toBe(200);
    expect(meResponse.body.companyName).toBeTruthy();

    await call(boss, "PATCH", `/v1/employees/${mike.id}`, { active: false });
    expect((await call(mike, "GET", "/v1/me")).status).toBe(401);
    expect((await signIn("mike", "longenough")).status).toBe(401);
    expect((await call(boss, "POST", "/v1/schedule", entry({ employeeIds: [mike.id] }))).status).toBe(422);
  });

  it("keeps you signed in when you change your own password", async () => {
    const res = await call(office, "PUT", `/v1/employees/${office.id}/login`, {
      username: "office",
      password: "password2",
    });
    expect(res.status).toBe(200);
    expect((await call(office, "GET", "/v1/me")).status).toBe(200);
  });
});

describe("schedule", () => {
  it("creates, edits with history, and cancels", async () => {
    const dates = ["2026-10-12", "2026-10-13"];
    expect((await call(worker, "POST", "/v1/schedule", entry({ dates }))).status).toBe(403);
    expect((await call(boss, "POST", "/v1/schedule", entry({ dates: ["2026-02-30"] }))).status).toBe(400);
    const made = await call(boss, "POST", "/v1/schedule", entry({ dates, employeeIds: [worker.id, office.id] }));
    expect(made.body.created).toBe(4);

    const day = async () =>
      (await call(boss, "GET", `/v1/schedule?date=${dates[0]}`)).body.plan.filter(
        (p: any) => p.employeeId === worker.id,
      );
    const [first] = await day();
    expect(first).toMatchObject({ jobTitle: "拉线", period: "day", status: "planned" });

    const edit = {
      employeeId: worker.id,
      date: dates[0],
      siteId: siteA,
      period: "day",
      stage: "fit_off",
      title: null,
      notes: "带梯子",
    };
    await call(boss, "PUT", `/v1/schedule/${first.id}`, edit);
    expect(await day()).toMatchObject([{ id: first.id, jobTitle: "装面板", notes: "带梯子" }]);
    // The colleague on the same job is unaffected.
    const all = (await call(boss, "GET", `/v1/schedule?date=${dates[0]}`)).body.plan;
    expect(all.find((p: any) => p.employeeId === office.id).jobTitle).toBe("拉线");

    const { body: moved } = await call(boss, "PUT", `/v1/schedule/${first.id}`, { ...edit, siteId: siteB });
    expect((await day()).map((p: any) => p.status).sort()).toEqual(["moved", "planned"]);
    expect((await call(boss, "DELETE", `/v1/schedule/${moved.id}`)).status).toBe(200);
    expect((await call(boss, "DELETE", `/v1/schedule/${moved.id}`)).status).toBe(404);
    const log = await db
      .select()
      .from(schema.scheduleChanges)
      .where(eq(schema.scheduleChanges.fromEntryId, moved.id));
    expect(log).toMatchObject([{ toEntryId: null, changedBy: boss.id }]);
  });

  it("keeps the morning when the AI moves someone's afternoon", async () => {
    await call(boss, "POST", "/v1/schedule", entry());
    const user = { id: boss.id, companyId: boss.companyId, name: "boss", role: "owner" as const };
    const move = (from: string | null, to: string, period: "day" | "am" | "pm"): ProposedAction => ({
      type: "change_schedule",
      employee: { id: worker.id, spoken: "小张" },
      date: DATE,
      period,
      fromSite: from ? { id: from, spoken: "a" } : null,
      toSite: { id: to, spoken: "b" },
      timeNote: null,
      reason: null,
    });
    await db.transaction((tx) => applyActions(tx, user, [move(siteA, siteB, "pm")]));
    expect(await planned(worker.id)).toEqual([
      { siteId: siteA, period: "am" },
      { siteId: siteB, period: "pm" },
    ]);
    // Leaving a half-day site without naming a time only replaces that half.
    await db.transaction((tx) => applyActions(tx, user, [move(siteB, siteA, "day")]));
    expect(await planned(worker.id)).toEqual([
      { siteId: siteA, period: "am" },
      { siteId: siteA, period: "pm" },
    ]);
  });
});

describe("phone records", () => {
  it("shows my own visits only, and ignores a record sent twice", async () => {
    const at = "2026-10-06T20:00:00.000Z"; // 9:00 on 7 October in Auckland
    const visit = { id: crypto.randomUUID(), siteId: siteA, type: "manual_checkin", at };
    expect((await call(worker, "POST", "/v1/visits", visit)).status).toBe(201);
    expect((await call(worker, "POST", "/v1/visits", visit)).status).toBe(201);
    await call(office, "POST", "/v1/visits", { ...visit, id: undefined });
    expect((await call(otherBoss, "POST", "/v1/visits", { ...visit, id: undefined })).status).toBe(404);

    const mine = await call(worker, "GET", "/v1/schedule/me?date=2026-10-07");
    expect(mine.body.visits).toMatchObject([{ employeeId: worker.id, siteId: siteA, type: "manual_checkin", at }]);
    expect((await call(boss, "GET", "/v1/schedule?date=2026-10-07")).body.visits).toHaveLength(2);
    expect((await call(otherBoss, "GET", "/v1/schedule/me?date=2026-10-07")).body.visits).toEqual([]);

    const note = { id: crypto.randomUUID(), note: "sent twice" };
    await call(worker, "POST", `/v1/sites/${siteB}/notes`, note);
    await call(worker, "POST", `/v1/sites/${siteB}/notes`, note);
    const { body } = await call(worker, "GET", `/v1/sites/${siteB}/progress`);
    expect(body.notes.filter((n: any) => n.note === "sent twice")).toHaveLength(1);
  });
});

describe("sites", () => {
  it("edits structure without losing progress on rooms that stay", async () => {
    const load = async () =>
      (await call(boss, "GET", "/v1/sites")).body.find((s: any) => s.id === siteB);
    const site = await load();
    const [ground, first] = site.levels;
    const [kitchen, lounge] = ground.rooms;
    // Workers may tick progress, but not restructure.
    const tick = await call(worker, "PUT", `/v1/sites/${siteB}/progress`, {
      updates: [{ roomId: kitchen.id, stage: "rough_in", status: "in_progress", remainingDays: 0.5 }],
    });
    expect(tick.status).toBe(200);
    expect((await call(worker, "PATCH", `/v1/sites/${siteB}`, { displayName: "x" })).status).toBe(403);

    const res = await call(boss, "PATCH", `/v1/sites/${siteB}`, {
      aliases: ["老王家"],
      levels: [
        // Kitchen moves upstairs, Lounge and the whole ground floor go, a garage is added.
        { id: first.id, name: "Upstairs", rooms: [{ id: kitchen.id, name: "Big Kitchen" }, { name: "Garage" }] },
      ],
    });
    expect(res.status).toBe(200);
    const after = await load();
    expect(after.aliases).toEqual(["老王家"]);
    expect(after.displayName).toBe("22 Smith St");
    expect(after.levels.map((l: any) => [l.name, l.rooms.map((r: any) => r.name)])).toEqual([
      ["Upstairs", ["Big Kitchen", "Garage"]],
    ]);
    expect((await call(boss, "GET", `/v1/sites/${siteB}/progress`)).body.rooms).toEqual([
      { roomId: kitchen.id, stage: "rough_in", status: "in_progress", remainingDays: 0.5 },
    ]);

    // Overall progress: 2 rooms × 5 stages + 4 default work items.
    const item = after.items[0].id;
    await call(worker, "PATCH", `/v1/sites/${siteB}/items/${item}`, { status: "done" });
    await call(worker, "PUT", `/v1/sites/${siteB}/progress`, {
      updates: [{ roomId: kitchen.id, stage: "prewire", status: "done" }],
    });
    expect((await load()).progress).toEqual({
      done: 2,
      total: 14,
      rooms: { prewire: 1, rough_in: 1, fit_off: 0, testing: 0, certification: 0, finished: 0 },
    });

    // A room from another site can't be pulled in, and the failed edit changes nothing.
    const foreign = (await call(otherBoss, "GET", "/v1/sites")).body[0].levels[0].rooms[0].id;
    const bad = await call(boss, "PATCH", `/v1/sites/${siteB}`, {
      displayName: "changed",
      levels: [{ name: "X", rooms: [{ id: foreign, name: "stolen" }] }],
    });
    expect(bad.status).toBe(422);
    expect((await load()).displayName).toBe("22 Smith St");
    expect(lounge.id).not.toBe(kitchen.id);
  });

  it("does not schedule onto archived sites", async () => {
    await call(boss, "PATCH", `/v1/sites/${siteA}`, { archived: true });
    expect((await call(boss, "POST", "/v1/schedule", entry())).status).toBe(422);
    await call(boss, "PATCH", `/v1/sites/${siteA}`, { archived: false });
  });
});

describe("materials and work report", () => {
  const when = (day: string, time: string) => new Date(`${day}T${time}:00+13:00`).toISOString(); // NZDT
  const line = (name: string, quantity: number, unit = "米", materialId: string | null = null) => ({ materialId, name, unit, quantity });
  const record = (who: Person, site: string, body: object) => call(who, "POST", `/v1/sites/${site}/materials`, body);

  it("manages the company's list, by managers only", async () => {
    const added = await call(boss, "POST", "/v1/materials", { name: "1.5 线", unit: "米" });
    expect(added.status).toBe(201);
    expect((await call(office, "POST", "/v1/materials", { name: "1.5 线", unit: "米" })).status).toBe(409);
    expect((await call(worker, "POST", "/v1/materials", { name: "x", unit: "个" })).status).toBe(403);
    expect((await call(otherBoss, "PATCH", `/v1/materials/${added.body.id}`, { name: "x" })).status).toBe(404);
    expect((await call(otherBoss, "GET", "/v1/materials")).body).toEqual([]);
    expect((await call(worker, "GET", "/v1/materials")).body.map((m: any) => m.name)).toEqual(["1.5 线"]);
  });

  it("records what came and what is left, once per id", async () => {
    const id = crypto.randomUUID();
    const [{ id: cable }] = (await call(worker, "GET", "/v1/materials")).body;
    // Named with an old name but the right id, plus one that isn't on the list yet.
    const brought = { id, move: "brought", at: when("2026-10-05", "07:30"), lines: [line("1.5", 100, "米", cable), line("暖风机", 2, "个")] };
    expect((await record(worker, siteA, brought)).status).toBe(201);
    expect((await record(worker, siteA, brought)).status).toBe(201);
    expect((await call(boss, "GET", "/v1/sites")).body.find((s: any) => s.id === siteA).uncounted.count).toBe(2);
    await record(boss, siteA, {
      move: "left_on_site",
      employeeId: worker.id,
      at: when("2026-10-05", "16:00"),
      lines: [line("1.5 线", 35), line("暖风机", 0, "个")],
    });
    const list = (await call(worker, "GET", `/v1/sites/${siteA}/materials`)).body;
    expect(list.map((r: any) => [r.employeeId, r.move, r.lines.length])).toEqual([
      [worker.id, "left_on_site", 2],
      [worker.id, "brought", 2],
    ]);
    expect((await call(boss, "GET", "/v1/sites")).body.find((s: any) => s.id === siteA).uncounted).toBeNull();
    expect((await call(worker, "GET", "/v1/materials")).body).toHaveLength(2);
  });

  it("keeps companies and people apart", async () => {
    const body = { move: "brought", at: when("2026-10-05", "08:00"), lines: [line("1.5 线", 1)] };
    expect((await record(otherBoss, siteA, body)).status).toBe(404);
    expect((await call(otherBoss, "GET", `/v1/sites/${siteA}/materials`)).status).toBe(404);
    expect((await record(worker, siteA, { ...body, employeeId: boss.id })).status).toBe(403);
    expect((await record(boss, siteA, { ...body, employeeId: otherBoss.id })).status).toBe(422);
    // A material id of another company is not used; the name goes on the own list.
    const [mine] = (await call(boss, "GET", "/v1/materials")).body;
    await record(otherBoss, otherSite, { ...body, lines: [line("偷来的", 1, "个", mine.id)] });
    expect((await call(otherBoss, "GET", "/v1/materials")).body.map((m: any) => m.name)).toEqual(["偷来的"]);

    const id = crypto.randomUUID();
    await record(boss, siteB, { ...body, id });
    const path = `/v1/sites/${siteB}/materials/${id}`;
    expect((await call(worker, "DELETE", path)).status).toBe(403);
    await call(otherBoss, "DELETE", path);
    expect((await call(boss, "GET", `/v1/sites/${siteB}/materials`)).body).toHaveLength(1);
    expect((await call(boss, "DELETE", path)).status).toBe(200);
    expect((await call(boss, "DELETE", path)).status).toBe(200);
    expect((await call(boss, "GET", `/v1/sites/${siteB}/materials`)).body).toHaveLength(0);
  });

  it("reports hours, finished work and materials for a period", async () => {
    const day = "2026-10-05";
    const range = `/v1/reports/work?from=${day}&to=${day}`;
    const site = (await call(boss, "GET", "/v1/sites")).body.find((s: any) => s.id === siteA);
    const master = site.levels[1].rooms[0];
    await call(worker, "POST", "/v1/visits", { siteId: siteA, type: "manual_checkin", at: when(day, "08:00") });
    await call(worker, "POST", "/v1/visits", { siteId: siteA, type: "manual_checkout", at: when(day, "12:15") });
    const progress = (who: Person, status: string, at: string) =>
      call(who, "PUT", `/v1/sites/${siteA}/progress`, { updates: [{ roomId: master.id, stage: "testing", status }], at });
    await progress(worker, "done", when(day, "11:00"));
    await progress(boss, "done", when(day, "18:00")); // no change: still the worker's
    await call(worker, "PATCH", `/v1/sites/${siteA}/items/${site.items[0].id}`, { status: "done", at: when(day, "11:30") });

    const { status, body } = await call(boss, "GET", range);
    expect(status).toBe(200);
    expect(body.stays.filter((s: any) => s.employeeId === worker.id).at(-1)).toMatchObject({ siteId: siteA, minutes: 255 });
    expect(body.work).toEqual([
      { employeeId: worker.id, siteId: siteA, date: day, level: "First", name: "Master", stage: "testing", status: "done" },
      { employeeId: worker.id, siteId: siteA, date: day, level: null, name: site.items[0].name, stage: null, status: "done" },
    ]);
    expect(body.uses.map((u: any) => [u.name, u.quantity])).toEqual([["1.5 线", 65], ["暖风机", 2]]);

    expect((await call(worker, "GET", range)).status).toBe(403);
    const other = (await call(otherBoss, "GET", range)).body;
    expect([other.stays, other.work, other.uses, other.sites.length]).toEqual([[], [], [], 1]);
    expect((await call(boss, "GET", "/v1/reports/work?from=2026-10-05&to=2026-10-01")).status).toBe(400);
  });

  it("keeps the stock per warehouse and van, and takes counts from the phone", async () => {
    const inventory = async (who: Person) => (await call(who, "GET", "/v1/inventory")).body;
    const at = async (name: string) => (await inventory(boss)).items.find((m: any) => m.name === name);
    const now = () => new Date().toISOString();
    const save = (who: Person, body: object) => call(who, "POST", "/v1/inventory", body);
    const [warehouse, foreign] = await Promise.all(
      [boss, otherBoss].map(async (p) => {
        const [row] = await db.insert(schema.stockPlaces).values({ companyId: p.companyId, name: "仓库", kind: "warehouse" }).returning();
        return row!.id;
      }),
    );
    expect((await call(worker, "POST", "/v1/stock-places", { name: "x", employeeId: null })).status).toBe(403);
    expect((await call(boss, "POST", "/v1/stock-places", { name: "x", employeeId: otherBoss.id })).status).toBe(422);
    const van = (await call(boss, "POST", "/v1/stock-places", { name: "小张的车", employeeId: worker.id })).body.id;
    expect((await call(worker, "GET", "/v1/stock-places")).body.map((p: any) => p.name)).toEqual(["仓库", "小张的车"]);
    expect((await call(otherBoss, "PATCH", `/v1/stock-places/${van}`, { name: "x" })).status).toBe(404);
    expect((await call(boss, "PATCH", `/v1/stock-places/${warehouse}`, { active: false })).status).toBe(422);

    // Bought, partly loaded into the van, then taken to a site from there (nobody said from where).
    expect((await at("1.5 线")).quantity).toBeNull();
    expect((await save(boss, { kind: "in", placeId: warehouse, lines: [line("1.5 线", 300), line("网线", 100)] })).status).toBe(201);
    expect((await save(boss, { kind: "in", placeId: van, fromPlaceId: warehouse, lines: [line("1.5 线", 120)] })).status).toBe(201);
    expect((await save(boss, { kind: "in", placeId: foreign, lines: [line("1.5 线", 1)] })).status).toBe(422);
    await record(worker, siteB, { move: "brought", at: now(), lines: [line("1.5 线", 100)] });
    await record(worker, siteB, { move: "brought", at: now(), placeId: null, lines: [line("1.5 线", 50)] });
    await record(worker, siteB, { move: "taken_back", at: now(), placeId: warehouse, lines: [line("1.5 线", 30)] });
    const { id, ...cable } = await at("1.5 线");
    expect(cable).toMatchObject({ quantity: 230, places: [{ placeId: warehouse, quantity: 210 }, { placeId: van, quantity: 20 }] });

    // The owner asks for a count of the van and of a site.
    const task = (placeId: string | null, siteId: string | null, assigneeId = worker.id) => ({
      due: "2026-10-05",
      targets: [{ placeId, siteId, assigneeId }],
    });
    expect((await call(worker, "POST", "/v1/count-tasks", task(van, null))).status).toBe(403);
    expect((await call(boss, "POST", "/v1/count-tasks", task(foreign!, null))).status).toBe(422);
    expect((await call(boss, "POST", "/v1/count-tasks", task(null, otherSite))).status).toBe(422);
    expect((await call(boss, "POST", "/v1/count-tasks", task(van, null, otherBoss.id))).status).toBe(422);
    await call(boss, "POST", "/v1/count-tasks", task(van, null));
    await call(boss, "POST", "/v1/count-tasks", task(null, siteA));
    await call(boss, "POST", "/v1/count-tasks", task(warehouse!, null, office.id));
    const mine = (await call(worker, "GET", "/v1/count-tasks")).body;
    expect(mine.map((t: any) => [t.placeId, t.siteId])).toEqual(expect.arrayContaining([[van, null], [null, siteA]]));
    expect(mine).toHaveLength(2);
    const vanTask = mine.find((t: any) => t.placeId === van);
    // Names only: people should count, not copy.
    expect(vanTask.known).toEqual([{ materialId: id, name: "1.5 线", unit: "米" }]);
    expect((await call(otherBoss, "GET", "/v1/count-tasks")).body).toEqual([]);

    const finish = (who: Person, taskId: string, lines: object[]) => call(who, "POST", `/v1/count-tasks/${taskId}/done`, { at: now(), lines });
    expect((await finish(otherBoss, vanTask.id, [])).status).toBe(404);
    const all = (await call(boss, "GET", "/v1/count-tasks")).body;
    expect((await finish(worker, all.find((t: any) => t.placeId === warehouse).id, [])).status).toBe(403);
    expect((await finish(worker, vanTask.id, [line("1.5 线", 15, "米", id), line("水晶头", 40, "个")])).status).toBe(201);
    await finish(worker, vanTask.id, [line("1.5 线", 999)]); // sent twice: only the first counts
    expect((await at("1.5 线")).places).toEqual([{ placeId: warehouse, quantity: 210 }, { placeId: van, quantity: 15 }]);
    const done = (await call(boss, "GET", "/v1/count-tasks")).body.find((t: any) => t.id === vanTask.id);
    expect(done.doneByName).toBe("worker");
    expect(done.result.find((r: any) => r.name === "1.5 线")).toEqual({ name: "1.5 线", unit: "米", counted: 15, expected: 20 });

    // On a site it is the same as recording what is left there.
    await finish(worker, mine.find((t: any) => t.siteId).id, [line("1.5 线", 12)]);
    const [left] = (await call(boss, "GET", `/v1/sites/${siteA}/materials`)).body;
    expect(left).toMatchObject({ move: "left_on_site", employeeId: worker.id, placeId: null, lines: [{ name: "1.5 线", quantity: 12 }] });
    expect((await call(worker, "GET", "/v1/count-tasks")).body).toEqual([]);

    await call(boss, "POST", "/v1/count-tasks", task(van, null));
    const [again] = (await call(worker, "GET", "/v1/count-tasks")).body;
    await call(otherBoss, "DELETE", `/v1/count-tasks/${again.id}`);
    expect((await call(worker, "DELETE", `/v1/count-tasks/${again.id}`)).status).toBe(403);
    expect((await call(worker, "GET", "/v1/count-tasks")).body).toHaveLength(1);
    await call(boss, "DELETE", `/v1/count-tasks/${again.id}`);
    expect((await call(worker, "GET", "/v1/count-tasks")).body).toEqual([]);

    // Corrections, and nobody else's business.
    const { entries } = (await call(boss, "GET", `/v1/inventory/${id}`)).body;
    expect(entries.filter((e: any) => e.placeId === van).map((e: any) => [e.kind, e.change, e.after])).toEqual([
      ["count", -5, 15],
      ["out", -100, 20],
      ["moved_in", 120, 120],
    ]);
    const change = `/v1/inventory/changes/${entries.find((e: any) => e.kind === "count").id}`;
    await call(otherBoss, "DELETE", change);
    expect((await at("1.5 线")).quantity).toBe(225);
    await call(boss, "DELETE", change);
    expect((await at("1.5 线")).quantity).toBe(230);
    for (const path of ["/v1/inventory", `/v1/inventory/${id}`]) expect((await call(worker, "GET", path)).status).toBe(403);
    expect((await save(worker, { kind: "in", placeId: van, lines: [line("1.5 线", 1)] })).status).toBe(403);
    expect((await call(otherBoss, "GET", `/v1/inventory/${id}`)).status).toBe(404);
    expect((await inventory(otherBoss)).places.map((p: any) => p.id)).toEqual([foreign]);
  });
});
