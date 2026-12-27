/** In-memory API with made-up data. Replaces @/lib/api in the demo build; a refresh resets it. */
import {
  ApiError,
  DEFAULT_SITE_ITEMS,
  NZ_TIME_ZONE,
  STAGE_LABELS,
  addDays,
  nzDate,
  siteProgressTotals,
  startOfWeek,
  type ApiClient,
  type EmployeeRow,
  type Me,
  type PlanRow,
  type ProgressStatus,
  type SchedulePeriod,
  type Site,
  type SiteProgress,
  type Stage,
  type VisitRow,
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
function mark(key: string, level: string, stage: Stage, status: ProgressStatus, only?: string[], remainingDays: number | null = null) {
  for (const r of site(key).levels.find((l) => l.name === level)!.rooms) {
    if (!only || only.includes(r.name)) progressOf(key).rooms.push({ roomId: r.id, stage, status, remainingDays });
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
const setItem = (key: string, name: string, status: ProgressStatus, remainingDays: number | null = null) =>
  Object.assign(site(key).items.find((i) => i.name === name)!, { status, remainingDays });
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

function nzToday(time: string) {
  const options = ["+13:00", "+12:00"].map((o) => new Date(`${today}T${time}:00${o}`));
  const local = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: NZ_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
  return (options.find((d) => local(d) === time) ?? options[0]!).toISOString();
}
const visits = (
  [
    ["zhang", "wang", "enter", "07:42"],
    ["mike", "smith", "manual_checkin", "07:55"],
    ["li", "cafe", "enter", "08:10"],
    ["zhang", "wang", "exit", "12:05"],
    ["zhang", "smith", "enter", "12:38"],
  ] as [string, string, VisitRow["type"], string][]
)
  .map(([employeeId, siteId, type, time]) => ({ employeeId, siteId, type, at: nzToday(time) }))
  .filter((v) => Date.parse(v.at) <= Date.now());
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
  setRoomProgress: async (key, { updates }) => {
    const p = progressOf(key);
    for (const u of updates) {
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
  setSiteItemStatus: async (key, itemId, v) =>
    Object.assign(site(key).items.find((i) => i.id === itemId)!, { status: v.status, remainingDays: v.remainingDays ?? null }),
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
