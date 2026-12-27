export const SITE_COLORS = [
  "#dcf596", "#dcd8f6", "#f9dcc8", "#cbe4f5", "#f6e6b0", "#f5d3e2", "#cdebd9", "#d9dce6",
] as const;

const hash = (text: string) => [...text].reduce((h, c) => (h * 31 + c.codePointAt(0)!) >>> 0, 7);

const colorOf = new Map<string, number>();

/**
 * Index into SITE_COLORS; a site keeps its colour on every screen.
 * Starts from a hash of the id and moves on if another site already has that colour.
 */
export function siteColorIndex(siteId: string) {
  let color = colorOf.get(siteId);
  if (color === undefined) {
    const first = hash(siteId) % SITE_COLORS.length;
    const taken = new Set(colorOf.values());
    color = first;
    for (let i = 0; i < SITE_COLORS.length && taken.has(color); i++) color = (first + i + 1) % SITE_COLORS.length;
    if (taken.size === SITE_COLORS.length) color = first;
    colorOf.set(siteId, color);
  }
  return color;
}
