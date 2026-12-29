import {
  MOVE_LABELS,
  clock,
  materialStock,
  nzDate,
  nzMinutes,
  quantityText,
  shortDate,
  stockText,
  uncounted,
  type MaterialRecord,
} from '@sparkytalk/shared';
import { useRouter } from 'expo-router';
import { ClipboardCheck, PackagePlus, Trash2 } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, Card, RoundButton, T } from '@/components/ui';
import { outbox, useMaterials } from '@/lib/data';
import { useSession } from '@/lib/session';
import { C } from '@/lib/theme';

const RECENT = 3;

/** On the site page: what is here, and buttons to record what came and what is left. */
export function SiteMaterialsCard({ siteId, records, leaving }: { siteId: string; records: MaterialRecord[]; leaving: boolean }) {
  const router = useRouter();
  const user = useSession()?.user;
  const [all, setAll] = useState(false);
  const { stock } = materialStock(records);
  const open = uncounted(stock);
  const shown = all ? records : records.slice(0, RECENT);
  return (
    <Card>
      <View>
        <T kind="heading">材料</T>
        <T kind="small" color="muted">
          {stock.length ? '收工时记一下剩多少，用掉的会自动算' : '记下你带来的材料，收工时再记剩多少'}
        </T>
      </View>
      {stock.length > 0 && (
        <View>
          {stock.map((m, i) => (
            <View key={`${m.name} ${m.unit}`} style={[s.line, i > 0 && s.divided]}>
              <T kind="strong">{m.name}</T>
              <T kind="small" color={m.uncountedSince ? 'creamText' : 'muted'}>
                {stockText(m)}
                {m.uncountedSince ? '，还没记剩余' : ''}
              </T>
            </View>
          ))}
        </View>
      )}
      <View style={s.row}>
        <Button
          title="我带了材料"
          icon={PackagePlus}
          variant="secondary"
          style={s.flex}
          onPress={() => router.push(`/stock/${siteId}?kind=brought`)}
        />
        {stock.some((m) => m.onSite > 0) && (
          <Button
            title="记剩余"
            icon={ClipboardCheck}
            variant={open && leaving ? 'lime' : 'secondary'}
            style={s.flex}
            onPress={() => router.push(`/stock/${siteId}?kind=left`)}
          />
        )}
      </View>
      {shown.map((r) => {
        const at = new Date(r.at);
        return (
          <View key={r.id} style={[s.row, s.record]}>
            <View style={s.flex}>
              <T kind="small">
                {MOVE_LABELS[r.move]}：{r.lines.map((l) => `${l.name} ${quantityText(l)}`).join('、')}
              </T>
              <T kind="small" color="muted">
                {r.employeeName}，{shortDate(nzDate(at))} {clock(nzMinutes(at))}
              </T>
            </View>
            {(r.employeeId === user?.id || user?.role !== 'worker') && (
              <RoundButton
                icon={Trash2}
                label={`删除记录：${r.lines.map((l) => l.name).join('、')}`}
                onPress={() => outbox.add({ kind: 'materials-delete', siteId, recordId: r.id })}
              />
            )}
          </View>
        );
      })}
      {records.length > RECENT && (
        <Button title={all ? '收起' : `全部 ${records.length} 条记录`} variant="secondary" onPress={() => setAll(!all)} />
      )}
    </Card>
  );
}

/** After leaving a site: materials that came and that nobody has counted since. */
export function LeftoverReminder({ siteId, siteName }: { siteId: string; siteName: string }) {
  const router = useRouter();
  const { records } = useMaterials(siteId);
  const { stock } = materialStock(records ?? []);
  if (!uncounted(stock)) return null;
  return (
    <Card style={{ backgroundColor: C.cream }}>
      <View>
        <T kind="heading">{siteName} 的材料还剩多少？</T>
        <T kind="small" color="creamText">
          还没记剩余：{stock.filter((m) => m.uncountedSince).map((m) => m.name).join('、')}
        </T>
      </View>
      <Button title="记剩余材料" icon={ClipboardCheck} onPress={() => router.push(`/stock/${siteId}?kind=left`)} />
    </Card>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
  line: { gap: 2, paddingVertical: 10 },
  divided: { borderTopWidth: 1, borderTopColor: C.line },
  record: { paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
});
