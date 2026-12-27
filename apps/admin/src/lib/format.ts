/** Aliases are typed as one line: "小张, David、阿伟". */
export function splitNames(text: string) {
  return [...new Set(text.split(/[,，、;；\n]/).map((s) => s.trim()).filter(Boolean))];
}
