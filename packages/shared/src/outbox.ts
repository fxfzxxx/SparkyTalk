/**
 * Offline queue for what people record on their phone (site signal is poor): every record is
 * saved first and sent when there is a connection, in order. Screens show the last data from the
 * server with the waiting records laid over it (`withPending…`).
 */
import { ApiError, type ApiClient, type VisitRow } from "./api-client";
import { nzDate, type LocalDate } from "./dates";
import { errorText } from "./errors";
import type { CountTask, FinishCountInput } from "./inventory";
import type { MaterialRecord, RecordMaterialsInput } from "./materials";
import type { SetRoomProgressInput, SetSiteItemStatusInput, SetSiteLocationInput, Site, SiteProgress } from "./schemas/domain";
import type { SiteVisitEventType } from "./enums";

export type OutboxRecord =
  | { kind: "visit"; siteId: string; siteName: string; type: SiteVisitEventType; location: Site["location"] }
  | { kind: "progress"; siteId: string; updates: SetRoomProgressInput["updates"] }
  | { kind: "item"; siteId: string; itemId: string; input: SetSiteItemStatusInput }
  | { kind: "note"; siteId: string; note: string }
  | { kind: "materials"; siteId: string; move: RecordMaterialsInput["move"]; placeId?: string | null; lines: RecordMaterialsInput["lines"] }
  /** `siteId` when it is a site that was counted. */
  | { kind: "count"; siteId: string | null; taskId: string; lines: FinishCountInput["lines"] }
  | { kind: "materials-delete"; siteId: string; recordId: string }
  | { kind: "location"; siteId: string; input: SetSiteLocationInput };

export interface OutboxEntry {
  id: string;
  userId: string;
  userName: string;
  /** When it happened, not when it was sent. */
  at: string;
  tries: number;
  record: OutboxRecord;
  /** Set when the server refused it for good; it is then only kept to tell the user. */
  problem?: string;
}

/** Give up on a record the server keeps crashing on, so it can't block the ones behind it. */
const MAX_SERVER_ERRORS = 5;

/** No connection, signed out, or the server is busy: worth sending again later. */
function isTemporary(err: unknown) {
  return !(err instanceof ApiError) || err.status >= 500 || [401, 408, 429].includes(err.status);
}

function send(api: ApiClient, { id, at, record: r }: OutboxEntry): Promise<unknown> {
  switch (r.kind) {
    case "visit":
      return api.recordVisit({ id, siteId: r.siteId, type: r.type, at, location: r.location });
    case "progress":
      return api.setRoomProgress(r.siteId, { updates: r.updates, at });
    case "item":
      return api.setSiteItemStatus(r.siteId, r.itemId, { ...r.input, at });
    case "note":
      return api.addSiteNote(r.siteId, r.note, id);
    case "materials":
      return api.recordMaterials(r.siteId, { id, move: r.move, placeId: r.placeId, at, lines: r.lines });
    case "count":
      return api.finishCountTask(r.taskId, { at, lines: r.lines });
    case "materials-delete":
      return api.deleteMaterialRecord(r.siteId, r.recordId);
    case "location":
      return api.setSiteLocation(r.siteId, r.input);
  }
}

export function createOutbox(options: {
  api: ApiClient;
  /** The signed-in person; records are only ever sent as the person who made them. */
  user: () => { id: string; name: string } | null;
  newId: () => string;
  load: () => OutboxEntry[];
  save: (entries: OutboxEntry[]) => void;
  /** Called with each record the server accepted, before it leaves the queue. */
  onSent?: (entry: OutboxEntry) => void;
}) {
  const { api, user, newId, onSent } = options;
  let entries = options.load();
  let running: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  function update(next: OutboxEntry[]) {
    entries = next;
    options.save(entries);
    listeners.forEach((fn) => fn());
  }

  async function run() {
    for (;;) {
      const next = entries.find((e) => !e.problem && e.userId === user()?.id);
      if (!next) return;
      try {
        await send(api, next);
        onSent?.(next);
        update(entries.filter((e) => e.id !== next.id));
      } catch (err) {
        const tries = next.tries + (err instanceof ApiError && err.status === 500 ? 1 : 0);
        if (isTemporary(err) && tries < MAX_SERVER_ERRORS) {
          if (tries !== next.tries) update(entries.map((e) => (e.id === next.id ? { ...e, tries } : e)));
          return;
        }
        // The site was located by someone else in the meantime: nothing the user needs to know.
        if (next.record.kind === "location") update(entries.filter((e) => e.id !== next.id));
        else update(entries.map((e) => (e.id === next.id ? { ...e, problem: errorText(err) } : e)));
      }
    }
  }

  const flush = () => (running ??= run().finally(() => (running = null)));
  return {
    entries: () => entries,
    add(record: OutboxRecord, at = new Date()) {
      const who = user();
      if (!who) return;
      const entry = { id: newId(), userId: who.id, userName: who.name, at: at.toISOString(), tries: 0, record };
      update([...entries, entry]);
      void flush();
    },
    /** Sends what is waiting; resolves when done or when the connection fails. */
    flush,
    dismiss: (id: string) => update(entries.filter((e) => e.id !== id)),
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => void listeners.delete(fn);
    },
  };
}

export function withPendingProgress(siteId: string, data: SiteProgress, entries: OutboxEntry[]): SiteProgress {
  let { rooms, notes } = data;
  for (const { id, at, userName, record: r } of entries) {
    if (r.siteId !== siteId) continue;
    if (r.kind === "progress") {
      const changed = r.updates.map((u) => ({ ...u, remainingDays: u.remainingDays ?? null }));
      rooms = [
        ...rooms.filter((c) => !changed.some((u) => u.roomId === c.roomId && u.stage === c.stage)),
        ...changed,
      ];
    } else if (r.kind === "note" && !notes.some((n) => n.id === id)) {
      notes = [{ id, note: r.note, createdByName: userName, createdAt: at }, ...notes];
    }
  }
  return { rooms, notes };
}

/** Newest first, like the server's list. */
export function withPendingMaterials(siteId: string, records: MaterialRecord[], entries: OutboxEntry[]): MaterialRecord[] {
  let next = records;
  for (const { id, at, userId, userName, record: r } of entries) {
    if (r.siteId !== siteId) continue;
    if (r.kind === "count" && r.lines.length && !next.some((m) => m.id === id)) {
      next = [{ id, siteId, employeeId: userId, employeeName: userName, move: "left_on_site", at, placeId: null, lines: r.lines }, ...next];
    } else if (r.kind === "materials-delete") next = next.filter((m) => m.id !== r.recordId);
    else if (r.kind === "materials" && !next.some((m) => m.id === id)) {
      next = [{ id, siteId, employeeId: userId, employeeName: userName, move: r.move, at, placeId: r.placeId ?? null, lines: r.lines }, ...next];
    }
  }
  return next;
}

export function withPendingSites<T extends Site>(sites: T[], entries: OutboxEntry[]): T[] {
  return sites.map((site) => {
    let next = site;
    for (const { record: r } of entries) {
      if (r.siteId !== site.id) continue;
      if (r.kind === "item") {
        const change = { status: r.input.status, remainingDays: r.input.remainingDays ?? null };
        next = { ...next, items: next.items.map((i) => (i.id === r.itemId ? { ...i, ...change } : i)) };
      } else if (r.kind === "location" && !next.location) {
        next = { ...next, location: r.input.location };
      }
    }
    return next;
  });
}

/** A day's arrivals and departures including the ones not sent yet, in time order. */
export function withPendingVisits(date: LocalDate, visits: VisitRow[], entries: OutboxEntry[]): VisitRow[] {
  const waiting = entries.flatMap(({ at, userId, userName, record: r }) =>
    r.kind === "visit" && nzDate(new Date(at)) === date
      ? [{ employeeId: userId, employeeName: userName, siteId: r.siteId, siteName: r.siteName, type: r.type, at }]
      : [],
  );
  const known = new Set(visits.map((v) => `${v.employeeId} ${v.type} ${Date.parse(v.at)}`));
  return [...visits, ...waiting.filter((v) => !known.has(`${v.employeeId} ${v.type} ${Date.parse(v.at)}`))].sort(
    (a, b) => Date.parse(a.at) - Date.parse(b.at),
  );
}

/** Tasks that still have to be counted: finished ones disappear before they are sent. */
export const withPendingCounts = (tasks: CountTask[], entries: OutboxEntry[]) =>
  tasks.filter((t) => !entries.some(({ record: r }) => r.kind === "count" && r.taskId === t.id));
