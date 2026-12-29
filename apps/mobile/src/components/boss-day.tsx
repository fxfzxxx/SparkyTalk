import {
  ATTENTION_LABEL,
  attentionItems,
  clock,
  nzDate,
  toStays,
  type CountTask,
  type EmployeeRow,
  type LocalDate,
  type PlanRow,
  type SiteRow,
  type VisitRow,
} from '@sparkytalk/shared';
import { useRouter } from 'expo-router';
import { ChevronRight, Phone } from 'lucide-react-native';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { Avatar, Badge, Card, Empty, RoundButton, SiteDot, T, type Tone } from '@/components/ui';
import { C } from '@/lib/theme';

type Day = { plan: PlanRow[]; visits: VisitRow[] };

/** Plan vs actual for one person. */
function statusOf(plan: PlanRow[], visits: VisitRow[], date: LocalDate): { tone: Tone; label: string; detail: string } {
  const stays = toStays(visits);
  const last = stays.at(-1);
  const planned = [...new Set(plan.map((p) => p.siteName))].join('、');
  if (!last) {
    if (!plan.length) return { tone: 'neutral', label: '没有安排', detail: '' };
    if (date > nzDate()) return { tone: 'neutral', label: '已安排', detail: planned };
    return { tone: 'warn', label: '还没到场', detail: `计划 ${planned}` };
  }
  const offPlan = !plan.some((p) => p.siteId === last.siteId);
  const time = last.end === null ? `${clock(last.start)} 到` : `${clock(last.start)}–${clock(last.end)}`;
  const detail = `${last.siteName}，${time}${offPlan && planned ? `，计划 ${planned}` : ''}`;
  if (offPlan) return { tone: 'bad', label: '计划外', detail };
  return last.end === null ? { tone: 'good', label: '在场', detail } : { tone: 'neutral', label: '已离场', detail };
}

function Stat({ label, value, dark }: { label: string; value: number; dark?: boolean }) {
  return (
    <View style={[s.stat, dark && { backgroundColor: C.ink }]}>
      <T kind="small" style={{ color: dark ? '#c9c8d2' : C.muted }}>
        {label}
      </T>
      <T kind="number" style={{ color: dark ? '#ffffff' : C.ink }}>
        {value}
      </T>
    </View>
  );
}

/** Owner's view of a day: numbers, what needs attention, and who is where. */
export function BossDay({ date, day, staff, sites, tasks }: { date: LocalDate; day: Day; staff: EmployeeRow[]; sites: SiteRow[]; tasks: CountTask[] }) {
  const router = useRouter();
  const plan = day.plan.filter((p) => p.status === 'planned');
  const items = attentionItems({ date, plan, visits: day.visits, staff, sites, tasks });
  const scheduled = new Set(plan.map((p) => p.employeeId));
  const here = staff.filter((p) => toStays(day.visits.filter((v) => v.employeeId === p.id)).at(-1)?.end === null);
  const arrived = new Set(day.visits.map((v) => v.employeeId));
  const people = staff.filter(
    (p) => scheduled.has(p.id) || arrived.has(p.id) || (p.active && p.role === 'worker'),
  );
  const busySites = sites.filter((x) => plan.some((p) => p.siteId === x.id));

  return (
    <>
      <View style={s.stats}>
        <Stat dark label="安排出工" value={scheduled.size} />
        <Stat label="现在在场" value={here.length} />
        <Stat label="还没到场" value={[...scheduled].filter((id) => !arrived.has(id)).length} />
      </View>

      {items.length > 0 && (
        <Card>
          <View style={s.between}>
            <T kind="heading">需要处理</T>
            <Badge tone="good">{items.length} 件</Badge>
          </View>
          {items.map((i) => {
            const phone = staff.find((p) => p.id === i.employeeId)?.phone;
            return (
              <View key={i.id} style={s.item}>
                <View style={[s.level, { backgroundColor: i.level === 'high' ? C.red : i.level === 'medium' ? C.orange : C.track }]} />
                <View style={s.flex}>
                  <T kind="strong">
                    {i.title} {ATTENTION_LABEL[i.kind]}
                  </T>
                  <T kind="small" color="muted">
                    {i.kind === 'off-plan' ? `在 ${i.detail}，` : ''}
                    {i.reason}
                  </T>
                </View>
                {i.siteId && <RoundButton icon={ChevronRight} label={`打开 ${i.title}`} onPress={() => router.push(`/site/${i.siteId}`)} />}
                {phone && <RoundButton icon={Phone} label={`打电话给 ${i.title}`} onPress={() => void Linking.openURL(`tel:${phone}`)} />}
              </View>
            );
          })}
        </Card>
      )}

      <Card>
        <T kind="heading">谁在哪</T>
        {people.length === 0 && <Empty title="还没有员工" />}
        {people.map((p) => {
          const status = statusOf(
            plan.filter((x) => x.employeeId === p.id),
            day.visits.filter((v) => v.employeeId === p.id),
            date,
          );
          return (
            <View key={p.id} style={s.item}>
              <Avatar name={p.name} />
              <View style={s.flex}>
                <T kind="strong">{p.name}</T>
                {status.detail !== '' && (
                  <T kind="small" color="muted">
                    {status.detail}
                  </T>
                )}
              </View>
              <Badge tone={status.tone}>{status.label}</Badge>
            </View>
          );
        })}
      </Card>

      {busySites.length > 0 && (
        <Card>
          <T kind="heading">有人干活的工地</T>
          {busySites.map((x) => (
            <Pressable key={x.id} accessibilityRole="link" style={s.item} onPress={() => router.push(`/site/${x.id}`)}>
              <SiteDot siteId={x.id} />
              <T kind="strong" style={s.flex}>
                {x.displayName}
              </T>
              <T kind="small" color="muted">
                {new Set(plan.filter((p) => p.siteId === x.id).map((p) => p.employeeId)).size} 人，完成{' '}
                {x.progress.total ? Math.round((x.progress.done / x.progress.total) * 100) : 0}%
              </T>
              <ChevronRight size={18} color={C.muted} />
            </Pressable>
          ))}
        </Card>
      )}
    </>
  );
}

const s = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, padding: 14, gap: 2, backgroundColor: C.surface, borderRadius: 24 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  level: { width: 8, height: 8, borderRadius: 4 },
  flex: { flex: 1 },
});
