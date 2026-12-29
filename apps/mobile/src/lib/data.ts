/**
 * What the screens show: the last answer from the server, kept on the phone, with records
 * that are still waiting to be sent laid over it (packages/shared/src/outbox.ts).
 */
import {
  ApiError,
  createOutbox,
  errorText,
  nzDate,
  addDays,
  withPendingCounts,
  withPendingMaterials,
  withPendingProgress,
  withPendingSites,
  withPendingVisits,
  type CountTask,
  type LocalDate,
  type Material,
  type MaterialRecord,
  type OutboxEntry,
  type PlanRow,
  type SiteProgress,
  type StockPlace,
  type SiteRow,
  type VisitRow,
} from '@sparkytalk/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { api } from '@/lib/api';
import { readLocal, writeLocal } from '@/lib/local';
import { getSession } from '@/lib/session';

type Day = { date: LocalDate; plan: PlanRow[]; visits: VisitRow[] };
/** Data by key, for one person: "sites", "staff", "progress:<site>", "catalogue", "places", "tasks", "materials:<site>", "me:<date>", "board:<date>". */
type Cache = { userId: string | null; values: Record<string, unknown> };

const EMPTY: Cache = { userId: null, values: {} };
let cache = readLocal<Cache>('cache', EMPTY);
/** Goes up with every record sent, to notice answers that were on their way before it. */
let sent = 0;
const listeners = new Set<() => void>();

function setCache(change: Record<string, unknown>) {
  const userId = getSession()?.user.id ?? null;
  const values = { ...(cache.userId === userId ? cache.values : {}), ...change };
  const oldest = addDays(nzDate(), -2);
  for (const key of Object.keys(values)) {
    const date = /^(?:me|board):(.+)$/.exec(key)?.[1];
    if (date && date < oldest) delete values[key];
  }
  cache = { userId, values };
  writeLocal('cache', cache);
  listeners.forEach((fn) => fn());
}

export function clearCache() {
  cache = EMPTY;
  writeLocal('cache', cache);
}

function cached<T>(key: string): T | null {
  return cache.userId === getSession()?.user.id ? ((cache.values[key] as T | undefined) ?? null) : null;
}

/** Name of a site for the background task, which only knows its id. */
export const siteNameOf = (id: string) =>
  cached<SiteRow[]>('sites')?.find((s) => s.id === id)?.displayName ?? '工地';

const uuid = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const n = Math.floor(Math.random() * 16);
    return (c === 'x' ? n : (n & 3) | 8).toString(16);
  });

/** Every change to the server's copy that the screens hold, once the server has accepted it. */
function keep(entry: OutboxEntry) {
  sent++;
  const { siteId } = entry.record;
  const date = nzDate(new Date(entry.at));
  const change: Record<string, unknown> = {};
  const apply = <T>(key: string, fn: (value: T) => T) => {
    const value = cached<T>(key);
    if (value) change[key] = fn(value);
  };
  apply<SiteRow[]>('sites', (v) => withPendingSites(v, [entry]));
  apply<CountTask[]>('tasks', (v) => withPendingCounts(v, [entry]));
  if (siteId) apply<SiteProgress>(`progress:${siteId}`, (v) => withPendingProgress(siteId, v, [entry]));
  if (siteId) apply<MaterialRecord[]>(`materials:${siteId}`, (v) => withPendingMaterials(siteId, v, [entry]));
  for (const key of [`me:${date}`, `board:${date}`]) {
    apply<Day>(key, (v) => ({ ...v, visits: withPendingVisits(date, v.visits, [entry]) }));
  }
  setCache(change);
}

export const outbox = createOutbox({
  api,
  user: () => getSession()?.user ?? null,
  newId: uuid,
  load: () => readLocal<OutboxEntry[]>('outbox', []),
  save: (entries) => writeLocal('outbox', entries),
  onSent: keep,
});

/** My records that are not on the server: `waiting` for a connection, or `refused` by it. */
export function useOutbox() {
  const all = useSyncExternalStore(outbox.subscribe, outbox.entries, outbox.entries);
  const userId = getSession()?.user.id;
  return useMemo(() => {
    const mine = all.filter((e) => e.userId === userId);
    return { waiting: mine.filter((e) => !e.problem), refused: mine.filter((e) => e.problem) };
  }, [all, userId]);
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export interface Loaded {
  /** Set when the last attempt failed; there can still be older data to show. */
  error: string | null;
  loading: boolean;
  reload: () => Promise<void>;
}

/** Cached data for `key`, refreshed whenever the screen is shown. */
function useData<T>(key: string, load: () => Promise<T>): Loaded & { data: T | null } {
  const data = useSyncExternalStore(
    subscribe,
    () => cached<T>(key),
    () => null,
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    if (!getSession()) return;
    setLoading(true);
    try {
      let before: number;
      let answer: T;
      do {
        await outbox.flush();
        before = sent;
        answer = await load();
      } while (before !== sent);
      setCache({ [key]: answer });
      setError(null);
    } catch (err) {
      const older = !(err instanceof ApiError) && cached(key) !== null;
      setError(older ? '没有信号，显示的是上次的内容' : errorText(err));
    } finally {
      setLoading(false);
    }
    // `load` only depends on what is in the key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );
  return { data, error, loading, reload };
}

export function useSites() {
  const { waiting } = useOutbox();
  const { data, ...rest } = useData('sites', api.sites);
  const sites = useMemo(() => data && withPendingSites(data, waiting), [data, waiting]);
  return { sites, ...rest };
}

export function useProgress(siteId: string) {
  const { waiting } = useOutbox();
  const { data, ...rest } = useData(`progress:${siteId}`, () => api.siteProgress(siteId));
  const progress = useMemo(() => data && withPendingProgress(siteId, data, waiting), [siteId, data, waiting]);
  return { progress, ...rest };
}

/** What came to a site and what was left there, newest first. */
export function useMaterials(siteId: string) {
  const { waiting } = useOutbox();
  const { data, ...rest } = useData<MaterialRecord[]>(`materials:${siteId}`, () => api.siteMaterials(siteId));
  const records = useMemo(() => data && withPendingMaterials(siteId, data, waiting), [siteId, data, waiting]);
  return { records, ...rest };
}

/** The company's list to pick from. */
export function useCatalogue() {
  const { data, ...rest } = useData<Material[]>('catalogue', api.materials);
  return { materials: data, ...rest };
}

/** Warehouse and vans. */
export function usePlaces() {
  const { data, ...rest } = useData<StockPlace[]>('places', api.stockPlaces);
  return { places: data, ...rest };
}

const TASKS_MS = 60_000;

/** What still has to be counted; looks for new tasks while the screen is open. */
export function useCountTasks() {
  const { waiting } = useOutbox();
  const { data, ...rest } = useData<CountTask[]>('tasks', async () => (await api.countTasks()).filter((t) => !t.doneAt));
  const tasks = useMemo(() => data && withPendingCounts(data, waiting), [data, waiting]);
  const { reload } = rest;
  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => void reload(), TASKS_MS);
      const front = AppState.addEventListener('change', (state) => state === 'active' && void reload());
      return () => {
        clearInterval(timer);
        front.remove();
      };
    }, [reload]),
  );
  return { tasks, ...rest };
}

function useDay(key: 'me' | 'board', date: LocalDate) {
  const { waiting } = useOutbox();
  const { data, ...rest } = useData<Day>(`${key}:${date}`, () =>
    key === 'me' ? api.mySchedule(date) : api.board(date),
  );
  const day = useMemo(
    () => data && { ...data, visits: withPendingVisits(date, data.visits, waiting) },
    [date, data, waiting],
  );
  return { day, ...rest };
}
/** My own jobs and arrivals. */
export const useMyDay = (date: LocalDate) => useDay('me', date);
/** Everyone's. */
export const useBoard = (date: LocalDate) => useDay('board', date);

export function useStaff() {
  const { data, ...rest } = useData('staff', api.employees);
  return { staff: data, ...rest };
}
