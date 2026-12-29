/** In-memory API with made-up data. Replaces @/lib/api in the demo build; a refresh resets it. */
import {
  ApiError,
  DEFAULT_SITE_ITEMS,
  DEFAULT_MATERIALS,
  STAGE_LABELS,
  addDays,
  buildInventory,
  buildWorkReport,
  countResult,
  defaultPlace,
  expectedAt,
  materialInventory,
  materialStock,
  nzDate,
  nzTime,
  siteProgressTotals,
  startOfWeek,
  stockMove,
  uncounted,
  type ApiClient,
  type EmployeeRow,
  type Material,
  type MaterialMove,
  type MaterialRecord,
  type Me,
  type PlanRow,
  type ProgressStatus,
  type SchedulePeriod,
  type Site,
  type SiteProgress,
  type Stage,
  type VisitRow,
  type CountTask,
  type StockEvent,
  type StockPlace,
  type WorkEvent,
} from "@sparkytalk/shared";

let n = 0;
const id = () => `x${++n}`;
const today = nzDate();
const monday = startOfWeek(today);
const fail = (status: number, error: string) => new ApiError(status, { error });

const person = (key: string, name: string, role: EmployeeRow["role"], aliases: string[], username: string | null = null, phone: string | null = null): EmployeeRow =>
  ({ id: key, name, role, aliases, username, phone, active: true });
const staff: EmployeeRow[] = [
  person("aaron", "Aaron Li", "owner", ["老板", "Aaron"], "admin"),
  person("mike", "Mike Brown", "worker", ["Mike"], null, "021 555 0101"),
  person("sarah", "Sarah Chen", "admin", ["Sarah"], "sarah", "021 555 0103"),
  person("zhang", "张伟", "worker", ["小张", "David"], "job", "021 555 0104"),
  person("li", "李强", "worker", ["小李", "Leo"], null, "021 555 0102"),
];

type Structure = { name: string; rooms: string[] }[];
function makeSite(key: string, input: { displayName: string; officialAddress?: string | null; legalDescription?: string | null; aliases?: string[]; floorAreaM2?: number | null; levels?: Structure }, location: Site["location"] = null): Site {
  return {
    id: key,
    displayName: input.displayName,
    officialAddress: input.officialAddress ?? null,
    legalDescription: input.legalDescription ?? null,
    aliases: input.aliases ?? [],
    floorAreaM2: input.floorAreaM2 ?? null,
    location,
    geofence: null,
    locationSource: location ? "pin" : null,
    archived: false,
    levels: (input.levels ?? []).map((l, i) => ({
      id: id(),
      name: l.name,
      sortOrder: i,
      rooms: l.rooms.map((name, j) => ({ id: id(), name, sortOrder: j })),
    })),
    items: DEFAULT_SITE_ITEMS.map((i) => ({ id: id(), ...i, status: "not_started", remainingDays: null })),
  };
}
const sites: Site[] = [
  makeSite("coast", { displayName: "151 Coast Rd", officialAddress: "151 Coast Road, Wainuiomata, Lower Hutt", floorAreaM2: 186, levels: [
    { name: "一楼", rooms: ["车库", "厨房", "客厅", "洗衣房"] },
    { name: "二楼", rooms: ["主人套房", "主卫", "次卧"] },
  ] }),
  makeSite("smith", { displayName: "22 Smith St", officialAddress: "22 Smith Street, Petone, Lower Hutt", aliases: ["Smith 家"], levels: [
    { name: "一楼", rooms: ["厨房", "客厅", "洗衣房", "车库"] },
    { name: "二楼", rooms: ["主卧", "主卫", "次卧", "书房"] },
  ] }, { lat: -41.2265, lng: 174.8716 }),
  makeSite("cafe", { displayName: "Jackson St Cafe", officialAddress: "180 Jackson Street, Petone", aliases: ["咖啡店"], levels: [
    { name: "店面", rooms: ["前厅", "吧台", "后厨"] },
  ] }, { lat: -41.2272, lng: 174.8745 }),
  makeSite("lot23", { displayName: "Lot 23, Stage 2 Kāpiti Views", legalDescription: "Lot 23 DP 512345", levels: [{ name: "一楼", rooms: ["厨房", "客厅"] }] }),
  makeSite("wang", { displayName: "老王那个新房", aliases: ["老王家"], levels: [
    { name: "一楼", rooms: ["厨房", "餐厅", "客厅", "客卫"] },
    { name: "二楼", rooms: ["主人套房", "卧室 2", "卧室 3"] },
  ] }),
];
const site = (key: string) => {
  const s = sites.find((x) => x.id === key);
  if (!s) throw fail(404, "not_found");
  return s;
};

const progress = new Map<string, SiteProgress>();
const progressOf = (key: string) => {
  const p = progress.get(key) ?? { rooms: [], notes: [] };
  progress.set(key, p);
  return p;
};
/** The nth working day before today. */
function workday(back: number) {
  let day = today;
  for (let left = back; left > 0; ) {
    day = addDays(day, -1);
    if (addDays(startOfWeek(day), 5) > day) left--;
  }
  return day;
}
const past = (back: number, time: string) => {
  const at = nzTime(workday(back), time).getTime();
  return new Date(Math.min(at, Date.now())).toISOString();
};

const work: WorkEvent[] = [];
/** Logs a change of a room's stage or a work item, like the API does. */
function logWork(employeeId: string, siteId: string, targetId: string, stage: Stage | null, status: ProgressStatus, at = new Date().toISOString()) {
  const s = site(siteId);
  const level = s.levels.find((l) => l.rooms.some((r) => r.id === targetId));
  const name = (level?.rooms ?? s.items).find((x) => x.id === targetId)!.name;
  work.push({ employeeId, siteId, at, targetId, level: level?.name ?? null, name, stage, status });
}
const REGULAR: Record<string, string> = { smith: "mike", wang: "zhang", cafe: "li" };
/** How many working days ago the demo's work was done. */
const AGO: Record<Stage, number> = { prewire: 5, rough_in: 1, fit_off: 0, testing: 0, certification: 0 };

function mark(key: string, level: string, stage: Stage, status: ProgressStatus, only?: string[], remainingDays: number | null = null) {
  for (const r of site(key).levels.find((l) => l.name === level)!.rooms) {
    if (only && !only.includes(r.name)) continue;
    progressOf(key).rooms.push({ roomId: r.id, stage, status, remainingDays });
    logWork(REGULAR[key]!, key, r.id, stage, status, past(AGO[stage], "11:00"));
  }
}
mark("smith", "一楼", "prewire", "done");
mark("smith", "二楼", "prewire", "done");
mark("smith", "一楼", "rough_in", "done");
mark("smith", "二楼", "rough_in", "done", ["主卧", "主卫"]);
mark("smith", "二楼", "rough_in", "in_progress", ["次卧", "书房"], 0.5);
mark("wang", "一楼", "prewire", "done");
mark("wang", "一楼", "rough_in", "in_progress", ["厨房", "客厅"], 1);
mark("wang", "二楼", "prewire", "in_progress", undefined, 0.5);
mark("cafe", "店面", "prewire", "done");
mark("cafe", "店面", "rough_in", "done");
mark("cafe", "店面", "fit_off", "in_progress", ["后厨"], 1);
const setItem = (key: string, name: string, status: ProgressStatus, remainingDays: number | null = null) => {
  const item = Object.assign(site(key).items.find((i) => i.name === name)!, { status, remainingDays });
  logWork(REGULAR[key]!, key, item.id, null, status, past(1, "14:00"));
};
setItem("smith", "主线缆", "done");
setItem("smith", "配电箱", "in_progress", 0.5);
setItem("wang", "主线缆", "in_progress", 1);
const note = (key: string, text: string, by: string) =>
  progressOf(key).notes.unshift({ id: id(), note: text, createdByName: by, createdAt: new Date().toISOString() });
note("smith", "客户想在厨房多加两个插座，等老板报价", "Mike Brown");
note("wang", "二楼 downlight 还没到货", "张伟");

/** Names are joined when read, so renaming a person or site shows everywhere. */
type Entry = Omit<PlanRow, "employeeName" | "siteName" | "siteLocation" | "siteGeofence">;
const entries: Entry[] = [];
function shift(employeeId: string, siteId: string, date: string, stage: Stage | null, title: string | null, period: SchedulePeriod = "day", notes: string | null = null, status: Entry["status"] = "planned") {
  entries.push({ id: id(), jobId: id(), employeeId, siteId, date, stage, jobTitle: title || (stage ? STAGE_LABELS[stage].zh : "到场干活"), period, notes, status });
}
for (let i = 0; i < 12; i++) {
  const day = addDays(monday, i);
  if (i % 7 > 4 || day === today) continue;
  shift("zhang", i < 5 ? "wang" : "coast", day, "rough_in", null);
  shift("mike", "smith", day, i < 5 ? "rough_in" : "fit_off", null);
  if (i % 2 === 0) shift("li", "cafe", day, null, "换后厨照明", "am");
  shift("li", "wang", day, "prewire", null, i % 2 === 0 ? "pm" : "day");
}
shift("zhang", "wang", today, "rough_in", null, "day", null, "moved");
shift("zhang", "wang", today, "rough_in", null, "am");
shift("zhang", "smith", today, null, "急活：厨房跳闸", "pm", "客户 2 点后在家");
shift("mike", "smith", today, "rough_in", null, "day", "带长梯子");
shift("li", "wang", today, "prewire", null);

/** The past two weeks: everyone at their regular site, 李强 at the cafe in the mornings. */
const pastVisits = Array.from({ length: 9 }, (_, i) => i + 1).flatMap((back) =>
  (
    [
      ["zhang", "wang", "07:40", "15:35"],
      ["mike", "smith", "07:55", back === 2 ? null : "16:05"], // forgot to check out once
      ["li", "cafe", "08:05", "11:50"],
      ["li", "wang", "12:30", "15:50"],
    ] as const
  ).flatMap(([employeeId, siteId, from, to]) => [
    { employeeId, siteId, type: "enter" as VisitRow["type"], at: past(back, from) },
    ...(to ? [{ employeeId, siteId, type: "exit" as VisitRow["type"], at: past(back, to) }] : []),
  ]),
);
const todayVisits = (
  [
    ["zhang", "wang", "enter", "07:42"],
    ["mike", "smith", "manual_checkin", "07:55"],
    ["li", "cafe", "enter", "08:10"],
    ["zhang", "wang", "exit", "12:05"],
    ["zhang", "smith", "enter", "12:38"],
  ] as [string, string, VisitRow["type"], string][]
)
  .map(([employeeId, siteId, type, time]) => ({ employeeId, siteId, type, at: nzTime(today, time).toISOString() }))
  .filter((v) => Date.parse(v.at) <= Date.now());
const visits = [...pastVisits, ...todayVisits];
const visitsOn = (date: string, employeeId?: string): VisitRow[] =>
  visits
    .filter((v) => nzDate(new Date(v.at)) === date && (!employeeId || v.employeeId === employeeId))
    .map((v) => ({ ...v, employeeName: nameOf(v.employeeId), siteName: site(v.siteId).displayName }))
    .sort((a, b) => a.at.localeCompare(b.at));

const ORDER = { day: 0, am: 1, pm: 2 };
const nameOf = (key: string) => staff.find((e) => e.id === key)!.name;
const rows = (match: (e: Entry) => boolean): PlanRow[] =>
  entries
    .filter(match)
    .map((e) => {
      const s = site(e.siteId);
      return { ...e, employeeName: nameOf(e.employeeId), siteName: s.displayName, siteLocation: s.location, siteGeofence: s.geofence };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.employeeName.localeCompare(b.employeeName) || ORDER[a.period] - ORDER[b.period]);

const materials: Material[] = DEFAULT_MATERIALS.map((m) => ({ id: id(), ...m, active: true, minQuantity: null }));
let materialRecords: MaterialRecord[] = [];
const places: StockPlace[] = [
  { id: "warehouse", name: "仓库", kind: "warehouse", employeeId: null, employeeName: null, active: true },
  { id: "van-zhang", name: "张伟的车", kind: "van", employeeId: "zhang", employeeName: null, active: true },
  { id: "van-mike", name: "Mike 的车", kind: "van", employeeId: "mike", employeeName: null, active: true },
];
const placesNow = () => places.map((p) => ({ ...p, employeeName: p.employeeId && nameOf(p.employeeId) }));
function move(employeeId: string, siteId: string, kind: MaterialMove, at: string, lines: [string, number][], key = id()) {
  const unitOf = (name: string) => materials.find((m) => m.name === name)!.unit;
  materialRecords.push({
    id: key,
    siteId,
    employeeId,
    employeeName: "",
    move: kind,
    at,
    placeId: kind === "left_on_site" ? null : defaultPlace(places, employeeId)!.id,
    lines: lines.map(([name, quantity]) => ({ name, unit: unitOf(name), quantity })),
  });
}
move("mike", "smith", "brought", past(5, "07:58"), [["2.5 线", 200], ["底盒", 48]]);
move("mike", "smith", "left_on_site", past(5, "16:00"), [["2.5 线", 200], ["底盒", 6]]);
move("li", "smith", "brought", past(1, "07:50"), [["1.0 线", 100], ["1.5 线", 200]]);
move("mike", "smith", "left_on_site", past(1, "16:00"), [["1.0 线", 45], ["1.5 线", 70], ["2.5 线", 60]]);
move("zhang", "wang", "brought", past(3, "07:45"), [["1.5 线", 100], ["开关", 10]]);
move("zhang", "wang", "left_on_site", past(2, "15:30"), [["1.5 线", 15], ["开关", 4]]);
move("li", "cafe", "brought", past(3, "08:05"), [["LED 灯", 18], ["开关", 6]]);
move("li", "cafe", "taken_back", past(1, "11:45"), [["LED 灯", 4], ["开关", 0]]);
move("zhang", "wang", "brought", past(0, "07:45"), [["1.5 线", 200], ["底盒", 30]]);
const materialOf = (l: { name: string; unit: string }) =>
  materials.find((m) => m.name.toLowerCase() === l.name.toLowerCase() && m.unit === l.unit);
function needMaterial(l: { name: string; unit: string }) {
  const known = materialOf(l);
  if (known) return known;
  const row: Material = { id: id(), name: l.name, unit: l.unit, active: true, minQuantity: null };
  materials.push(row);
  return row;
}
type StockChange = { id: string; materialId: string; placeId: string; fromPlaceId: string | null; kind: "in" | "count"; quantity: number; at: string; by: string; note: string | null };
let stockChanges: StockChange[] = [];
function change(kind: StockChange["kind"], by: string, placeId: string, at: string, lines: [string, number][], over: Partial<StockChange> = {}) {
  for (const [name, quantity] of lines) {
    const materialId = materials.find((m) => m.name === name)!.id;
    stockChanges.push({ id: id(), materialId, placeId, fromPlaceId: null, kind, quantity, at, by, note: null, ...over });
  }
}
for (const [name, minQuantity] of [["1.0 线", 100], ["1.5 线", 300], ["2.5 线", 100], ["LED 灯", 30], ["开关", 10], ["插座", 30], ["底盒", 30]] as const) {
  Object.assign(materials.find((m) => m.name === name)!, { minQuantity });
}
change("count", "sarah", "warehouse", past(6, "17:00"), [["1.0 线", 400], ["1.5 线", 500], ["2.5 线", 300], ["LED 灯", 40], ["开关", 30], ["插座", 24], ["底盒", 60], ["毛巾架", 3]]);
change("count", "mike", "van-mike", past(6, "17:30"), [["2.5 线", 200], ["底盒", 60], ["插座", 12]]);
change("count", "zhang", "van-zhang", past(6, "17:40"), [["1.5 线", 120], ["开关", 14], ["底盒", 10]]);
change("in", "sarah", "warehouse", past(2, "10:20"), [["1.5 线", 200]], { note: "批发商" });
change("in", "zhang", "van-zhang", past(1, "07:20"), [["1.5 线", 300], ["底盒", 40]], { fromPlaceId: "warehouse" });
const stockEvents = (): StockEvent[] => [
  ...stockChanges.flatMap(({ by, fromPlaceId, ...c }): StockEvent[] => {
    const event = { ...c, employeeName: nameOf(by), site: null, otherPlaceId: fromPlaceId };
    if (!fromPlaceId) return [event];
    return [{ ...event, kind: "moved_in" }, { ...event, kind: "moved_out", placeId: fromPlaceId, otherPlaceId: c.placeId }];
  }),
  ...recordsOf().flatMap((r) => {
    const kind = stockMove(r);
    if (!kind) return [];
    return r.lines
      .filter((l) => l.quantity)
      .map((l) => ({ id: r.id, materialId: materialOf(l)!.id, placeId: r.placeId!, kind, at: r.at, quantity: l.quantity, employeeName: r.employeeName, site: { id: r.siteId, name: site(r.siteId).displayName }, otherPlaceId: null, note: null }));
  }),
];
const inventoryNow = () =>
  buildInventory({ materials, places: placesNow(), events: stockEvents(), records: recordsOf(), sites: sites.map((x) => ({ id: x.id, name: x.displayName })) });
type Task = Omit<CountTask, "where" | "assigneeName" | "doneByName" | "known"> & { doneBy: string | null };
let countTasks: Task[] = [
  { id: "task-van", placeId: "van-zhang", siteId: null, assigneeId: "zhang", due: today, note: "明天要进货，先看看车上还有什么", createdAt: past(0, "08:30"), doneAt: null, doneBy: null, result: null },
  { id: "task-mike", placeId: "van-mike", siteId: null, assigneeId: "mike", due: addDays(today, -6), note: null, createdAt: past(7, "09:00"), doneAt: past(6, "17:30"), doneBy: "mike",
    result: [{ name: "2.5 线", unit: "米", counted: 200, expected: 230 }, { name: "底盒", unit: "个", counted: 60, expected: 60 }, { name: "插座", unit: "个", counted: 12, expected: null }] },
];
const recordsOf = (siteId?: string) =>
  materialRecords
    .filter((r) => !siteId || r.siteId === siteId)
    .map((r) => ({ ...r, employeeName: nameOf(r.employeeId) }))
    .sort((a, b) => b.at.localeCompare(a.at));

const noAi = async (): Promise<never> => {
  throw fail(503, "ai_unavailable");
};
const account = (key: string): Me => {
  const { id, name, role } = staff.find((e) => e.id === key)!;
  return { id, name, role, companyId: "demo", companyName: "Harbour Electric" };
};
let me = account("aaron");
let offline = false;
/** For the phone demo: look at the same data as someone else, or without a connection. */
export const setDemo = (change: { user?: string; offline?: boolean }) => {
  if (change.user) me = account(change.user);
  offline = change.offline ?? offline;
};

const mock: ApiClient = {
  login: async () => ({ token: "demo", user: me }),
  logout: async () => ({ ok: true }),
  me: async () => me,
  employees: async () => structuredClone(staff),
  createEmployee: async (input) => {
    const row = person(id(), input.name, input.role, input.aliases ?? [], null, input.phone ?? null);
    staff.push(row);
    return { id: row.id };
  },
  updateEmployee: async (key, input) => Object.assign(staff.find((e) => e.id === key)!, input),
  setEmployeeLogin: async (key, { username }) => {
    const name = username.trim().toLowerCase();
    if (staff.some((e) => e.username === name && e.id !== key)) throw fail(409, "username_taken");
    staff.find((e) => e.id === key)!.username = name; // the password is deliberately not kept
    return {};
  },
  sites: async () =>
    structuredClone(
      sites.map((s) => ({
        ...s,
        progress: siteProgressTotals(s, progressOf(s.id).rooms.filter((r) => r.status === "done")),
        uncounted: uncounted(materialStock(recordsOf(s.id)).stock),
      })),
    ),
  createSite: async (input) => {
    const s = makeSite(id(), input);
    sites.push(s);
    return { id: s.id };
  },
  updateSite: async (key, { levels, ...fields }) => {
    const s = Object.assign(site(key), fields);
    if (levels) {
      s.levels = levels.map((l, i) => ({
        id: l.id ?? id(),
        name: l.name,
        sortOrder: i,
        rooms: l.rooms.map((r, j) => ({ id: r.id ?? id(), name: r.name, sortOrder: j })),
      }));
    }
    return {};
  },
  setSiteLocation: async (key, { location, source }) => Object.assign(site(key), { location, locationSource: source }),
  siteProgress: async (key) => structuredClone(progressOf(key)),
  setRoomProgress: async (key, { updates, at }) => {
    const p = progressOf(key);
    for (const u of updates) {
      const before = p.rooms.find((r) => r.roomId === u.roomId && r.stage === u.stage)?.status ?? "not_started";
      if (before !== u.status) logWork(me.id, key, u.roomId, u.stage, u.status, at);
      p.rooms = p.rooms.filter((r) => r.roomId !== u.roomId || r.stage !== u.stage);
      p.rooms.push({ ...u, remainingDays: u.remainingDays ?? null });
    }
    return {};
  },
  addSiteNote: async (key, text) => note(key, text, me.name),
  addSiteItem: async (key, input) => {
    const item = { id: id(), name: input.name, aliases: input.aliases ?? [], status: "not_started" as const, remainingDays: null };
    site(key).items.push(item);
    return item;
  },
  setSiteItemStatus: async (key, itemId, v) => {
    const item = site(key).items.find((i) => i.id === itemId)!;
    if (item.status !== v.status) logWork(me.id, key, itemId, null, v.status, v.at);
    return Object.assign(item, { status: v.status, remainingDays: v.remainingDays ?? null });
  },
  deleteSiteItem: async (key, itemId) => {
    const s = site(key);
    s.items = s.items.filter((i) => i.id !== itemId);
    return {};
  },
  board: async (date = today) => ({
    date,
    plan: rows((e) => e.date === date),
    visits: visitsOn(date),
  }),
  scheduleRange: async (from, to, siteId) => ({
    plan: rows((e) => e.status === "planned" && e.date >= from && e.date <= to && (!siteId || e.siteId === siteId)),
  }),
  createSchedule: async (input) => {
    for (const date of input.dates) {
      for (const who of input.employeeIds) shift(who, input.siteId, date, input.stage ?? null, input.title ?? null, input.period, input.notes ?? null);
    }
    return { created: input.dates.length * input.employeeIds.length };
  },
  updateSchedule: async (key, input) => {
    const old = entries.find((e) => e.id === key && e.status === "planned");
    if (!old) throw fail(404, "not_found");
    const moved = (["siteId", "employeeId", "date", "period"] as const).some((k) => old[k] !== input[k]);
    if (moved) old.status = "moved";
    else entries.splice(entries.indexOf(old), 1);
    shift(input.employeeId, input.siteId, input.date, input.stage, input.title, input.period, input.notes);
    return {};
  },
  cancelSchedule: async (key) => Object.assign(entries.find((e) => e.id === key)!, { status: "cancelled" }),
  mySchedule: async (date = today) => ({ date, plan: rows((e) => e.date === date && e.employeeId === me.id), visits: visitsOn(date, me.id) }),
  recordVisit: async ({ siteId, type, at }) => visits.push({ employeeId: me.id, siteId, type, at }),
  materials: async () => structuredClone(materials),
  createMaterial: async ({ name, unit }) => {
    if (materials.some((m) => m.name === name && m.unit === unit)) throw fail(409, "material_exists");
    const row = { id: id(), name, unit, active: true, minQuantity: null };
    materials.push(row);
    return row;
  },
  updateMaterial: async (key, input) => {
    const m = materials.find((x) => x.id === key)!;
    if (input.name && materials.some((x) => x !== m && x.name === input.name && x.unit === m.unit)) throw fail(409, "material_exists");
    for (const r of materialRecords) for (const l of r.lines) if (l.name === m.name && l.unit === m.unit) l.name = input.name ?? l.name;
    return Object.assign(m, input);
  },
  siteMaterials: async (key) => structuredClone(recordsOf(site(key).id)),
  recordMaterials: async (key, input) => {
    input.lines.forEach(needMaterial);
    materialRecords.push({
      id: input.id ?? id(),
      siteId: key,
      employeeId: input.employeeId ?? me.id,
      employeeName: "",
      move: input.move,
      at: input.at,
      placeId: input.move === "left_on_site" || (input.move === "brought" && input.placeId === null)
        ? null
        : (input.placeId ?? defaultPlace(places, input.employeeId ?? me.id)!.id),
      lines: input.lines.map(({ name, unit, quantity }) => ({ name, unit, quantity })),
    });
    return {};
  },
  deleteMaterialRecord: async (_, recordId) => {
    materialRecords = materialRecords.filter((r) => r.id !== recordId);
    return {};
  },
  stockPlaces: async () => structuredClone(placesNow()),
  createVan: async ({ name, employeeId }) => {
    const van: StockPlace = { id: id(), name, kind: "van", employeeId, employeeName: null, active: true };
    places.push(van);
    return { id: van.id };
  },
  updateStockPlace: async (key, input) => Object.assign(places.find((p) => p.id === key)!, input),
  inventory: async () => structuredClone(inventoryNow()),
  inventoryItem: async (key) => structuredClone(materialInventory(materials.find((x) => x.id === key)!, placesNow(), stockEvents())),
  recordStock: async ({ kind, placeId, fromPlaceId, note, lines }) => {
    for (const l of lines) {
      const m = Object.assign(needMaterial(l), { active: true });
      stockChanges.push({ id: id(), materialId: m.id, placeId, fromPlaceId: fromPlaceId ?? null, kind, quantity: l.quantity, at: new Date().toISOString(), by: me.id, note: note ?? null });
    }
    return {};
  },
  countTasks: async () => {
    const inventory = inventoryNow();
    return structuredClone(
      countTasks
        .filter((t) => me.role !== "worker" || (t.assigneeId === me.id && !t.doneAt))
        .map(({ doneBy, ...t }) => ({
          ...t,
          where: t.placeId ? places.find((p) => p.id === t.placeId)!.name : site(t.siteId!).displayName,
          assigneeName: nameOf(t.assigneeId),
          doneByName: doneBy && nameOf(doneBy),
          known: t.doneAt ? [] : expectedAt(t, inventory).map(({ quantity: _, ...m }) => m),
        })),
    );
  },
  createCountTasks: async ({ targets, due, note }) => {
    const createdAt = new Date().toISOString();
    countTasks.push(...targets.map((t) => ({ ...t, id: id(), due, note: note ?? null, createdAt, doneAt: null, doneBy: null, result: null })));
    return {};
  },
  cancelCountTask: async (key) => {
    countTasks = countTasks.filter((t) => t.id !== key);
    return {};
  },
  finishCountTask: async (key, { at, lines }) => {
    const task = countTasks.find((t) => t.id === key)!;
    if (task.doneAt) return {};
    const result = countResult(lines, expectedAt(task, inventoryNow()));
    lines.forEach(needMaterial);
    if (task.siteId && lines.length) {
      materialRecords.push({ id: id(), siteId: task.siteId, employeeId: me.id, employeeName: "", move: "left_on_site", at, placeId: null, lines: lines.map(({ name, unit, quantity }) => ({ name, unit, quantity })) });
    } else if (task.placeId) change("count", me.id, task.placeId, at, lines.map((l) => [l.name, l.quantity]));
    Object.assign(task, { doneAt: at, doneBy: me.id, result });
    return {};
  },
  deleteStockChange: async (key) => {
    stockChanges = stockChanges.filter((c) => c.id !== key);
    return {};
  },
  workReport: async (from, to) =>
    buildWorkReport({
      from,
      to,
      people: staff.map(({ id, name }) => ({ id, name })),
      sites: sites.map((s) => ({ id: s.id, name: s.displayName })),
      visits: [...visits].sort((a, b) => a.at.localeCompare(b.at)),
      work,
      notes: [...progress].flatMap(([siteId, p]) =>
        p.notes.map((x) => ({ siteId, note: x.note, at: x.createdAt, employeeId: staff.find((e) => e.name === x.createdByName)!.id })),
      ),
      materials: recordsOf(),
    }),
  command: noAi,
  commandStream: noAi,
  uploadBlueprint: noAi,
  confirmCommand: noAi,
  confirmBlueprint: noAi,
  reject: async () => ({}),
};

export const api = new Proxy(mock, {
  get: (target, name: keyof ApiClient) =>
    offline ? async () => Promise.reject(new TypeError("offline")) : target[name],
});
export const getToken = () => "demo";
export const setToken = () => undefined;
