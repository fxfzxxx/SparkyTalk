import type { ProgressStatus, Stage } from "@sparkytalk/shared";
import { and, eq, inArray } from "drizzle-orm";
import type { Tx } from "../db/client";
import { levels, roomProgress, rooms, siteItems, workLog } from "../db/schema";
import type { AuthUser } from "./auth";

interface Change {
  status: ProgressStatus;
  remainingDays: number | null;
}

/** When a phone says it happened; a wrong clock can't put it in the future. */
export const pastTime = (at?: string) => new Date(Math.min(Date.now(), at ? Date.parse(at) : Infinity));

const values = (user: AuthUser, { status, remainingDays }: Change) => ({
  status,
  remainingDays: status === "in_progress" ? remainingDays : null,
  updatedBy: user.id,
  updatedAt: new Date(),
});

/** Sets room × stage cells and logs what changed. False when a room isn't part of the site. */
export async function setRoomProgress(
  tx: Tx,
  user: AuthUser,
  siteId: string,
  updates: (Change & { roomId: string; stage: Stage })[],
  at = new Date(),
): Promise<boolean> {
  const roomIds = [...new Set(updates.map((u) => u.roomId))];
  if (!roomIds.length) return true;
  const found = await tx
    .select({ id: rooms.id, name: rooms.name, level: levels.name })
    .from(rooms)
    .innerJoin(levels, eq(rooms.levelId, levels.id))
    .where(and(eq(levels.siteId, siteId), inArray(rooms.id, roomIds)));
  if (found.length !== roomIds.length) return false;
  const cells = await tx.select().from(roomProgress).where(inArray(roomProgress.roomId, roomIds));
  const before = new Map(cells.map((c) => [`${c.roomId} ${c.stage}`, c.status]));
  const log: (typeof workLog.$inferInsert)[] = [];
  for (const u of updates) {
    await tx
      .insert(roomProgress)
      .values({ roomId: u.roomId, stage: u.stage, ...values(user, u) })
      .onConflictDoUpdate({ target: [roomProgress.roomId, roomProgress.stage], set: values(user, u) });
    const key = `${u.roomId} ${u.stage}`;
    if ((before.get(key) ?? "not_started") === u.status) continue;
    before.set(key, u.status);
    const { name, level } = found.find((r) => r.id === u.roomId)!;
    log.push({ companyId: user.companyId, siteId, employeeId: user.id, targetId: u.roomId, level, name, stage: u.stage, status: u.status, at });
  }
  if (log.length) await tx.insert(workLog).values(log);
  return true;
}

/** Same for a work item. False when it isn't one of the site's. */
export async function setItemStatus(
  tx: Tx,
  user: AuthUser,
  siteId: string,
  itemId: string,
  change: Change,
  at = new Date(),
): Promise<boolean> {
  const mine = and(eq(siteItems.id, itemId), eq(siteItems.siteId, siteId));
  const [item] = await tx.select().from(siteItems).where(mine).for("update");
  if (!item) return false;
  await tx.update(siteItems).set(values(user, change)).where(mine);
  if (item.status !== change.status) {
    await tx.insert(workLog).values({
      companyId: user.companyId,
      siteId,
      employeeId: user.id,
      targetId: itemId,
      name: item.name,
      status: change.status,
      at,
    });
  }
  return true;
}
