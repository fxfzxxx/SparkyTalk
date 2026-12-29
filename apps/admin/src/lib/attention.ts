import type { AttentionItem } from "@sparkytalk/shared";

/** The page where an item can be dealt with. */
export const attentionHref = (item: AttentionItem) => (item.kind === "count-late" ? "/inventory" : item.siteId ? `/sites/${item.siteId}` : "/schedule");
