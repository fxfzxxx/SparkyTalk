/**
 * Fills the local demo company with a realistic week (staff, sites, roster, visits, progress),
 * so the screens can be looked at without using the AI.
 * Usage: pnpm db:demo   (after db:migrate; creates the demo company first if needed)
 * Only runs against a local database, and only once per database.
 */
import {
  DEFAULT_SITE_ITEMS,
  addDays,
  nzDate,
  nzTime,
  startOfWeek,
  type ProgressStatus,
  type SchedulePeriod,
  type Stage,
} from "@sparkytalk/shared";
import { and, eq } from "drizzle-orm";
import { saveMaterialRecord } from "../lib/materials";
import { setItemStatus, setRoomProgress } from "../lib/progress";
import { createSite, loadSites } from "../lib/sites";
import { db, type Tx } from "./client";
import {
  employees,
  jobs,
  scheduleEntries,
  siteItems,
  siteNotes,
  siteVisits,
  sites,
  materials,
  stockChanges,
  stockPlaces,
  countTasks,
} from "./schema";

const host = new URL(process.env.DATABASE_URL!).hostname;
if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) {
  console.error(`Demo data is only for a local database, not ${host}.`);
  process.exit(1);
}

const [boss] = await db.select().from(employees).where(eq(employees.username, "admin"));
if (!boss) {
  console.error("No demo company yet: run db:seed first.");
  process.exit(1);
}
const companyId = boss.companyId;
const MARKER = "22 Smith St";
const [done] = await db
  .select({ id: sites.id })
  .from(sites)
  .where(and(eq(sites.companyId, companyId), eq(sites.displayName, MARKER)));
if (done) {
  console.log("Demo data is already there.");
  process.exit(0);
}

const today = nzDate();
const monday = startOfWeek(today);

async function addSite(
  tx: Tx,
  name: string,
  address: string | null,
  aliases: string[],
  levels: { name: string; rooms: string[] }[],
  location: { lat: number; lng: number } | null,
) {
  const site = await createSite(tx, companyId, {
    displayName: name,
    officialAddress: address,
    legalDescription: null,
    aliases,
    floorAreaM2: null,
    levels,
  });
  if (location) {
    await tx
      .update(sites)
      .set({ location, geofence: { kind: "circle", center: location, radiusM: 60 }, locationSource: "pin" })
      .where(eq(sites.id, site.id));
  }
  return site.id;
}

await db.transaction(async (tx) => {
  const added = await tx
    .insert(employees)
    .values([
      { companyId, name: "李强", aliases: ["小李", "Leo"], role: "worker" as const, phone: "021 555 0102" },
      { companyId, name: "Sarah Chen", aliases: ["Sarah"], role: "admin" as const, phone: "021 555 0103" },
    ])
    .returning();
  const staff = [...(await tx.select().from(employees).where(eq(employees.companyId, companyId)))];
  const li = added[0]!.id;
  const others = staff.filter((e) => e.role === "worker" && e.id !== li);
  const zhang = others.find((e) => e.name === "张伟")?.id ?? li;
  const mike = others.find((e) => e.name.startsWith("Mike"))?.id ?? li;

  const smith = await addSite(tx, MARKER, "22 Smith Street, Petone, Lower Hutt", ["Smith 家"], [
    { name: "一楼", rooms: ["厨房", "客厅", "洗衣房", "车库"] },
    { name: "二楼", rooms: ["主卧", "主卫", "次卧", "书房"] },
  ], { lat: -41.2265, lng: 174.8716 });
  const wang = await addSite(tx, "老王那个新房", null, ["老王家"], [
    { name: "一楼", rooms: ["厨房", "餐厅", "客厅", "客卫"] },
    { name: "二楼", rooms: ["主人套房", "卧室 2", "卧室 3"] },
  ], null);
  const cafe = await addSite(tx, "Jackson St Cafe", "180 Jackson Street, Petone", ["咖啡店"], [
    { name: "店面", rooms: ["前厅", "吧台", "后厨"] },
  ], { lat: -41.2272, lng: 174.8745 });

  const shift = async (
    employeeId: string,
    siteId: string,
    day: string,
    stage: Stage | null,
    title: string,
    period: SchedulePeriod = "day",
    notes: string | null = null,
    status: "planned" | "moved" = "planned",
  ) => {
    const [job] = await tx
      .insert(jobs)
      .values({ companyId, siteId, title, stage, createdBy: boss.id })
      .returning({ id: jobs.id });
    await tx
      .insert(scheduleEntries)
      .values({ companyId, jobId: job!.id, siteId, employeeId, date: day, period, notes, status });
  };

  // Work days of this week and next, except today, which is set up by hand below.
  for (let i = 0; i < 12; i++) {
    const day = addDays(monday, i);
    if (i % 7 > 4 || day === today) continue;
    await shift(zhang, i < 5 ? wang : smith, day, "rough_in", "拉线");
    await shift(mike, smith, day, i < 5 ? "rough_in" : "fit_off", i < 5 ? "拉线" : "装面板");
    if (i % 2 === 0) await shift(li, cafe, day, null, "换后厨照明", "am");
    if (i % 2 === 0) await shift(li, wang, day, "prewire", "打洞/布管", "pm");
    else await shift(li, wang, day, "prewire", "打洞/布管");
  }
  // Today: one as planned, one re-planned at midday, one somewhere unplanned.
  await shift(zhang, wang, today, "rough_in", "拉线", "day", null, "moved");
  await shift(zhang, wang, today, "rough_in", "拉线", "am");
  await shift(zhang, smith, today, null, "急活：厨房跳闸", "pm", "客户 2 点后在家");
  await shift(mike, smith, today, "rough_in", "拉线", "day", "带长梯子");
  await shift(li, wang, today, "prewire", "打洞/布管");

  const visit = (employeeId: string, siteId: string, type: "enter" | "exit" | "manual_checkin", time: string) =>
    tx.insert(siteVisits).values({ companyId, employeeId, siteId, type, at: nzTime(today, time) });
  await visit(zhang, wang, "enter", "07:42");
  await visit(zhang, wang, "exit", "12:05");
  await visit(zhang, smith, "enter", "12:38");
  await visit(mike, smith, "manual_checkin", "07:55");
  await visit(li, cafe, "enter", "08:10");

  const all = await loadSites(tx, companyId);
  const as = (id: string) => ({ id, companyId, name: "", role: "worker" as const });
  const progress = async (
    siteId: string,
    level: string,
    stage: Stage,
    status: ProgressStatus,
    only?: string[],
    remainingDays: number | null = null,
  ) => {
    const rooms = all.find((s) => s.id === siteId)!.levels.find((l) => l.name === level)!.rooms;
    await setRoomProgress(
      tx,
      as(zhang),
      siteId,
      rooms.filter((r) => !only || only.includes(r.name)).map((r) => ({ roomId: r.id, stage, status, remainingDays })),
    );
  };
  await progress(smith, "一楼", "prewire", "done");
  await progress(smith, "二楼", "prewire", "done");
  await progress(smith, "一楼", "rough_in", "done");
  await progress(smith, "二楼", "rough_in", "done", ["主卧", "主卫"]);
  await progress(smith, "二楼", "rough_in", "in_progress", ["次卧", "书房"], 0.5);
  await progress(wang, "一楼", "prewire", "done");
  await progress(wang, "一楼", "rough_in", "in_progress", ["厨房", "客厅"], 1);
  await progress(wang, "二楼", "prewire", "in_progress", undefined, 0.5);
  await progress(cafe, "店面", "prewire", "done");
  await progress(cafe, "店面", "rough_in", "done");
  await progress(cafe, "店面", "fit_off", "in_progress", ["后厨"], 1);

  const item = (siteId: string, name: string, status: ProgressStatus, remainingDays: number | null = null) =>
    setItemStatus(tx, as(mike), siteId, all.find((s) => s.id === siteId)!.items.find((i) => i.name === name)!.id, {
      status,
      remainingDays,
    });
  await item(smith, "主线缆", "done");
  await item(smith, "配电箱", "in_progress", 0.5);
  await item(wang, "主线缆", "in_progress", 1);
  await tx
    .insert(siteItems)
    .values({ siteId: smith, name: "EV 充电桩", aliases: [], sortOrder: DEFAULT_SITE_ITEMS.length });

  const line = (name: string, unit: string, quantity: number) => ({ materialId: null, name, unit, quantity });
  const bring = (employeeId: string, siteId: string, time: string, lines: ReturnType<typeof line>[]) => {
    const at = nzTime(today, time);
    return saveMaterialRecord(tx, companyId, siteId, employeeId, { move: "brought", at: at.toISOString(), lines }, at);
  };
  const list = await tx.select().from(materials).where(eq(materials.companyId, companyId));
  const counted: Record<string, [number, number]> = {
    "1.0 线": [300, 100], "1.5 线": [600, 200], "2.5 线": [150, 100], "LED 灯": [45, 20], 开关: [32, 10], 插座: [50, 20], 底盒: [80, 30],
  };
  const [warehouse] = await tx.select().from(stockPlaces).where(eq(stockPlaces.companyId, companyId));
  const [van] = await tx.insert(stockPlaces).values({ companyId, name: "张伟的车", kind: "van", employeeId: zhang }).returning();
  await tx.insert(countTasks).values({ companyId, placeId: van!.id, assigneeId: zhang, createdBy: boss!.id, due: today, note: "明天要进货，先看看车上还有什么" });
  for (const m of list) {
    const stock = counted[m.name];
    if (!stock) continue;
    const [quantity, minQuantity] = stock;
    await tx.insert(stockChanges).values({ companyId, placeId: warehouse!.id, materialId: m.id, employeeId: boss!.id, kind: "count", quantity, at: nzTime(today, "07:00") });
    await tx.update(materials).set({ minQuantity }).where(eq(materials.id, m.id));
  }
  await bring(zhang, wang, "07:45", [line("1.5 线", "米", 200), line("底盒", "个", 30)]);
  await bring(mike, smith, "07:58", [line("2.5 线", "米", 100), line("插座", "个", 20)]);

  await tx.insert(siteNotes).values([
    { companyId, siteId: smith, note: "客户想在厨房多加两个插座，等老板报价", createdBy: mike },
    { companyId, siteId: wang, note: "二楼 downlight 还没到货", createdBy: zhang },
  ]);
});
console.log("Demo data added. 登录：admin / admin");
process.exit(0);
