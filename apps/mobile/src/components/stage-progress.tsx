import {
  STAGE_LABELS,
  Stage,
  type ProgressStatus,
  type SetRoomProgressInput,
  type SiteProgress,
  type SiteRow,
} from '@sparkytalk/shared';
import { Check, Undo2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { Button, Card, Empty, Rise, StatusPicker, T } from '@/components/ui';
import { outbox } from '@/lib/data';
import { C } from '@/lib/theme';

type Updates = SetRoomProgressInput['updates'];

const DAYS = [
  { value: 0.5, label: '半天' },
  { value: 1, label: '1 天' },
  { value: 2, label: '2 天' },
  { value: 3, label: '3 天' },
];

/**
 * Progress by stage and level: a room is only a few lights and sockets, so a whole level is
 * ticked at once and single rooms are switched on or off as exceptions.
 */
export function StageProgress({ site, progress }: { site: SiteRow; progress: SiteProgress }) {
  const levels = site.levels.filter((l) => l.rooms.length);
  const rooms = levels.flatMap((l) => l.rooms);
  const cell = (roomId: string, stage: Stage) =>
    progress.rooms.find((c) => c.roomId === roomId && c.stage === stage) ?? { status: 'not_started' as const, remainingDays: null };
  const doneIn = (stage: Stage, list = rooms) => list.filter((r) => cell(r.id, stage).status === 'done').length;

  // Opens on the stage the site is at, and stays there while it is being ticked off.
  const [stage, setStage] = useState<Stage>(() => Stage.options.find((x) => doneIn(x) < rooms.length) ?? 'certification');
  const [undo, setUndo] = useState<{ text: string; updates: Updates } | null>(null);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), 8000);
    return () => clearTimeout(timer);
  }, [undo]);

  function save(text: string, updates: Updates) {
    if (!updates.length) return;
    const before = updates.map((u) => {
      const { status, remainingDays } = cell(u.roomId, u.stage);
      return { roomId: u.roomId, stage: u.stage, status, remainingDays };
    });
    outbox.add({ kind: 'progress', siteId: site.id, updates });
    setUndo({ text, updates: before });
  }

  if (!rooms.length) {
    return (
      <Card>
        <Empty title="还没有房间">可以先更新下面的工作项，或者写备注</Empty>
      </Card>
    );
  }
  return (
    <Card>
      <T kind="heading">房间进度</T>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.stages} contentContainerStyle={s.stagesRow}>
        {Stage.options.map((x) => {
          const on = x === stage;
          const done = doneIn(x);
          return (
            <Pressable
              key={x}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              aria-selected={on}
              onPress={() => setStage(x)}
              style={[s.stage, on && { backgroundColor: C.ink }]}>
              <T kind="small" style={{ fontWeight: '500', color: on ? '#ffffff' : C.ink }}>
                {STAGE_LABELS[x].zh}
              </T>
              <T kind="small" style={{ color: on ? '#c9c8d2' : C.muted }}>
                {done === rooms.length ? '全部完成' : `${done}/${rooms.length} 间`}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>

      {levels.map((level) => {
        const cells = level.rooms.map((r) => ({ room: r, ...cell(r.id, stage) }));
        const done = cells.filter((c) => c.status === 'done').length;
        const status: ProgressStatus =
          done === cells.length ? 'done' : cells.some((c) => c.status !== 'not_started') ? 'in_progress' : 'not_started';
        const left = Math.max(0, ...cells.map((c) => c.remainingDays ?? 0));
        const open = cells.filter((c) => c.status !== 'done');

        const setLevel = (next: ProgressStatus) => {
          if (next === status) return;
          // "In progress" on a finished level reopens every room: which one it is gets tapped next.
          const changed = next === 'in_progress' && open.length ? open : cells;
          save(
            `${level.name}：${STAGE_LABELS[stage].zh}${next === 'done' ? '全部完成' : next === 'in_progress' ? '在做' : '没开始'}`,
            changed.filter((c) => c.status !== next).map((c) => ({ roomId: c.room.id, stage, status: next })),
          );
        };
        return (
          <View key={level.id} style={s.level}>
            <View style={s.between}>
              <T kind="strong">{level.name}</T>
              <T kind="small" color="muted">
                完成 {done}/{cells.length} 间
              </T>
            </View>
            <StatusPicker label={level.name} value={status} onChange={setLevel} />
            {status !== 'not_started' && (
              <View style={s.wrap}>
                {cells.map((c) => {
                  const on = c.status === 'done';
                  return (
                    <Pressable
                      key={c.room.id}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: on }}
                      aria-checked={on}
                      accessibilityLabel={`${level.name} ${c.room.name}`}
                      onPress={() =>
                        save(`${c.room.name}：${on ? '没做完' : '做完了'}`, [
                          { roomId: c.room.id, stage, status: on ? 'in_progress' : 'done' },
                        ])
                      }
                      style={({ pressed }) => [s.room, on && s.roomDone, pressed && { opacity: 0.6 }]}>
                      {on && <Check size={14} color={C.ink} />}
                      <T kind="small">{c.room.name}</T>
                    </Pressable>
                  );
                })}
              </View>
            )}
            {status === 'in_progress' && (
              <View style={s.wrap}>
                <T kind="small" color="muted">
                  还要
                </T>
                {DAYS.map((d) => {
                  const on = left === d.value;
                  return (
                    <Pressable
                      key={d.value}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      aria-pressed={on}
                      accessibilityLabel={`${level.name} 还要${d.label}`}
                      hitSlop={3}
                      onPress={() =>
                        save(
                          `${level.name}：${on ? '不写剩余时间' : `还要${d.label}`}`,
                          open.map((c) => ({ roomId: c.room.id, stage, status: 'in_progress', remainingDays: on ? null : d.value })),
                        )
                      }
                      style={[s.day, on && { backgroundColor: C.orange }]}>
                      <T kind="small">{d.label}</T>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </View>
        );
      })}

      {undo && (
        <Rise>
          <View style={s.undo} accessibilityLiveRegion="polite">
            <T kind="small" style={s.undoText}>
              {undo.text}
            </T>
            <Button
              title="撤销"
              icon={Undo2}
              variant="lime"
              style={s.undoButton}
              onPress={() => {
                outbox.add({ kind: 'progress', siteId: site.id, updates: undo.updates });
                setUndo(null);
              }}
            />
          </View>
        </Rise>
      )}
    </Card>
  );
}

const s = StyleSheet.create({
  stages: { marginHorizontal: -18 },
  stagesRow: { gap: 6, paddingHorizontal: 18 },
  stage: { minWidth: 88, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: C.sunken, borderRadius: 20 },
  level: { gap: 10, paddingTop: 14, borderTopWidth: 1, borderTopColor: C.line },
  between: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7 },
  room: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingHorizontal: 14,
    borderWidth: 1.5,
    borderColor: C.track,
    borderRadius: 20,
  },
  roomDone: { backgroundColor: C.lime, borderColor: C.lime },
  day: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 13, backgroundColor: C.sunken, borderRadius: 19 },
  undo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 6,
    paddingLeft: 18,
    backgroundColor: C.ink,
    borderRadius: 28,
  },
  undoText: { flex: 1, color: '#ffffff' },
  undoButton: { minHeight: 42 },
});
