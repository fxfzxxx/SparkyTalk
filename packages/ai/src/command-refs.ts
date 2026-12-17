/**
 * Short references for the command prompt.
 *
 * Output length is what makes progress reports slow: one update per room × stage,
 * and each used to repeat a 36-char UUID. The model now sees short refs
 * (E1 employee, S1 site, L1 level, R1 room, I1 item), may use a level ref to mean
 * "every room on that level", and code maps everything back to real ids here.
 * A ref the model makes up resolves to null, the same as "no confident match".
 */
import { addDays, weekday, type CommandInterpretation } from "@sparkytalk/shared";
import type { CommandContext } from "./interpret-command";

type Interpretation = CommandInterpretation;
type Action = Interpretation["actions"][number];
type ProgressAction = Extract<Action, { type: "report_progress" }>;
type RoomUpdate = ProgressAction["updates"][number];
type EntityRef = { id: string | null; spoken: string };

export interface CommandRefs {
  /** Context block for the user message. */
  text: string;
  /** Map refs in the model's output back to real ids and expand level refs to rooms. */
  resolve(interpretation: Interpretation): Interpretation;
}

export function buildCommandRefs(ctx: CommandContext): CommandRefs {
  const employeeIds = new Map<string, string>();
  const siteIds = new Map<string, string>();
  const roomIds = new Map<string, string>();
  const itemIds = new Map<string, string>();
  const levelRooms = new Map<string, string[]>();
  const refOf = new Map<string, string>(); // real id → ref, for the speaker / today lists

  const employees = ctx.employees.map((e, i) => {
    const ref = `E${i + 1}`;
    employeeIds.set(ref, e.id);
    refOf.set(e.id, ref);
    return { ref, name: e.name, aliases: e.aliases, role: e.role };
  });

  let levelN = 0;
  let roomN = 0;
  let itemN = 0;
  const sites = ctx.sites.map((s, i) => {
    const ref = `S${i + 1}`;
    siteIds.set(ref, s.id);
    refOf.set(s.id, ref);
    return {
      ref,
      name: s.displayName,
      address: s.officialAddress,
      aliases: s.aliases,
      levels: s.levels.map((l) => {
        const levelRef = `L${++levelN}`;
        const rooms = l.rooms.map((r) => {
          const roomRef = `R${++roomN}`;
          roomIds.set(roomRef, r.id);
          return { ref: roomRef, name: r.name };
        });
        levelRooms.set(levelRef, l.rooms.map((r) => r.id));
        return { ref: levelRef, name: l.name, rooms };
      }),
      items: s.items.map((it) => {
        const itemRef = `I${++itemN}`;
        itemIds.set(itemRef, it.id);
        return { ref: itemRef, name: it.name, aliases: it.aliases };
      }),
    };
  });

  const speakerRef = refOf.get(ctx.speaker.id);
  const todayRefs = ctx.speakerSitesToday.map((id) => refOf.get(id)).filter(Boolean);
  const text = [
    `Today in New Zealand: ${ctx.today} (${weekday(ctx.today)}). Tomorrow: ${addDays(ctx.today, 1)}.`,
    `Speaker: ${ctx.speaker.name} (${speakerRef ? `ref ${speakerRef}, ` : ""}role ${ctx.speaker.role}).`,
    `Speaker's sites today: ${JSON.stringify(todayRefs)}`,
    `Employees: ${JSON.stringify(employees)}`,
    `Sites: ${JSON.stringify(sites)}`,
  ].join("\n");

  const lookup = (map: Map<string, string>, ref: string | null) =>
    ref == null ? null : (map.get(ref.trim().toUpperCase()) ?? null);
  const entity = (map: Map<string, string>, e: EntityRef): EntityRef => ({ ...e, id: lookup(map, e.id) });

  function resolveUpdates(updates: RoomUpdate[]): RoomUpdate[] {
    // A named room beats the same room reached through its level, whatever the order.
    const byKey = new Map<string, { u: RoomUpdate; fromLevel: boolean }>();
    const unmatched: RoomUpdate[] = [];
    for (const u of updates) {
      const ref = u.roomId?.trim().toUpperCase() ?? null;
      const rooms = ref ? levelRooms.get(ref) : undefined;
      if (rooms) {
        for (const roomId of rooms) {
          const key = `${roomId}|${u.stage}`;
          if (!byKey.get(key) || byKey.get(key)!.fromLevel) byKey.set(key, { u: { ...u, roomId }, fromLevel: true });
        }
        continue;
      }
      const roomId = lookup(roomIds, ref);
      if (!roomId) {
        unmatched.push({ ...u, roomId: null });
        continue;
      }
      byKey.set(`${roomId}|${u.stage}`, { u: { ...u, roomId }, fromLevel: false });
    }
    return [...[...byKey.values()].map((v) => v.u), ...unmatched];
  }

  function resolveAction(a: Action): Action {
    switch (a.type) {
      case "create_job":
        return {
          ...a,
          site: entity(siteIds, a.site),
          assignees: a.assignees.map((e) => entity(employeeIds, e)),
        };
      case "change_schedule":
        return {
          ...a,
          employee: entity(employeeIds, a.employee),
          fromSite: a.fromSite ? entity(siteIds, a.fromSite) : null,
          toSite: entity(siteIds, a.toSite),
        };
      case "report_progress":
        return {
          ...a,
          site: entity(siteIds, a.site),
          updates: resolveUpdates(a.updates),
          items: a.items.map((it) => ({ ...it, itemId: lookup(itemIds, it.itemId) })),
        };
      case "clarify":
        return a;
    }
  }

  return {
    text,
    resolve: (i) => ({ ...i, actions: i.actions.map(resolveAction) }),
  };
}
