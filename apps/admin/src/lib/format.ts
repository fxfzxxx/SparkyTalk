import type { LocalDate } from "@sparkytalk/shared";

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

/** Aliases are typed as one line: "小张, David、阿伟". */
export function splitNames(text: string) {
  return [...new Set(text.split(/[,，、;；\n]/).map((s) => s.trim()).filter(Boolean))];
}
