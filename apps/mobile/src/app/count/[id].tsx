import { shortDate } from '@sparkytalk/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AddMaterial, AmountRows, useAmounts } from '@/components/amounts';
import { Screen } from '@/components/screen';
import { Button, Card, Empty, T } from '@/components/ui';
import { outbox, useCatalogue, useCountTasks } from '@/lib/data';
import { C } from '@/lib/theme';

/** The owner asked me to count what is in a van, the warehouse or on a site. */
export default function CountScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const load = useCountTasks();
  const catalogue = useCatalogue();
  const [all, setAll] = useState(false);
  const task = load.tasks?.find((t) => t.id === id);
  const known = task?.known ?? [];
  const others = (catalogue.materials ?? [])
    .filter((m) => m.active && !known.some((k) => k.materialId === m.id))
    .map((m) => ({ materialId: m.id, name: m.name, unit: m.unit }));
  const form = useAmounts([...known, ...others], true);
  const { rows, lines, invalid } = form;
  const count = known.length;
  const left = known.filter((k) => form.textOf(k).trim() === '').length;
  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
  // Nothing known and nothing found is an answer too.
  const nothing = !count && !lines.length;

  if (!task) {
    return (
      <Screen back title="盘点" loads={[load]}>
        {load.tasks && (
          <Card>
            <Empty title="这个任务已经点完或取消了" />
          </Card>
        )}
      </Screen>
    );
  }
  return (
    <Screen
      back
      title={`点一下${task.where}`}
      subtitle={`${shortDate(task.due)}前点完`}
      loads={[load, catalogue]}
      footer={
        <View style={s.footer}>
          {left > 0 && lines.length > 0 && (
            <T kind="small" color="creamText" style={s.center}>
              还有 {left} 种没填，会保持原来的数
            </T>
          )}
          <Button
            title={nothing ? '这里没有材料' : lines.length ? `点完了，交 ${lines.length} 种` : '填一下实际有多少'}
            variant={nothing ? 'secondary' : 'primary'}
            disabled={invalid || (!nothing && !lines.length)}
            onPress={() => {
              outbox.add({ kind: 'count', siteId: task.siteId, taskId: task.id, lines });
              close();
            }}
          />
        </View>
      }>
      {task.note && (
        <Card>
          <T>{task.note}</T>
        </Card>
      )}
      <T kind="small" color="muted" style={s.hint}>
        数一下实际有多少，照实填就行。{count > 0 ? '下面是应该有的，没有了就点「用完了」。' : '看到什么填什么，没有的不用填。'}
      </T>
      <AmountRows rows={rows.slice(0, count)} form={form} expected />
      {count > 0 && !all ? (
        <Button title="还有别的材料" variant="secondary" onPress={() => setAll(true)} />
      ) : (
        <>
          <AmountRows rows={rows.slice(count)} form={form} />
          <AddMaterial form={form} />
        </>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  hint: { paddingHorizontal: 6 },
  center: { textAlign: 'center' },
  footer: { gap: 8, paddingHorizontal: 14, paddingTop: 10, paddingBottom: 24, backgroundColor: C.bg },
});
