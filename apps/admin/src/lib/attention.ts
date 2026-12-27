import type { AttentionItem } from "@sparkytalk/shared";

/** The page where an item can be dealt with. */
export const attentionHref = (item: AttentionItem) => (item.siteId ? `/sites/${item.siteId}` : "/schedule");
