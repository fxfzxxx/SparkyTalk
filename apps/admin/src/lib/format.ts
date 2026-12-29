import { NZ_TIME_ZONE } from "@sparkytalk/shared";

/** Aliases are typed as one line: "小张, David、阿伟". */
export function splitNames(text: string) {
  return [...new Set(text.split(/[,，、;；\n]/).map((s) => s.trim()).filter(Boolean))];
}

/** "12/28 07:50" */
export const dateTime = (at: string) =>
  new Date(at).toLocaleString("zh-CN", { timeZone: NZ_TIME_ZONE, month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
