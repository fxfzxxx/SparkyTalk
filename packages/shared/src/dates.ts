/** All business dates are local to New Zealand. */
export const NZ_TIME_ZONE = "Pacific/Auckland";

/** A calendar date as YYYY-MM-DD (no time, no zone). */
export type LocalDate = string;

const LOCAL_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isLocalDate(value: string): value is LocalDate {
  return LOCAL_DATE_RE.test(value);
}

/** The calendar date in New Zealand at the given instant. */
export function nzDate(at: Date = new Date()): LocalDate {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: NZ_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return utc.toISOString().slice(0, 10);
}

/** The instant of a New Zealand wall-clock time ("07:30"), in summer or winter time. */
export function nzTime(date: LocalDate, time: string): Date {
  const options = ["+13:00", "+12:00"].map((offset) => new Date(`${date}T${time}:00${offset}`));
  const local = (d: Date) => d.toLocaleTimeString("en-GB", { timeZone: NZ_TIME_ZONE, hour: "2-digit", minute: "2-digit" });
  return options.find((d) => local(d) === time) ?? options[0]!;
}

/** Monday of the week containing `date`. */
export function startOfWeek(date: LocalDate): LocalDate {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(date, -((day + 6) % 7));
}

/** Weekday name in English for a local date, e.g. "Tuesday". */
export function weekday(date: LocalDate): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-NZ", {
    weekday: "long",
    timeZone: "UTC",
  });
}

const at = (date: LocalDate) => new Date(`${date}T00:00:00Z`);

/** "10月5日" */
export function shortDate(date: LocalDate) {
  const [, month, day] = date.split("-").map(Number);
  return `${month}月${day}日`;
}

/** "周一" */
export function dayName(date: LocalDate) {
  return at(date).toLocaleDateString("zh-CN", { weekday: "short", timeZone: "UTC" });
}
