import {
  PERIOD_LABELS,
  STAGE_LABELS,
  addDays,
  clock,
  duration,
  nzDate,
  nzMinutes,
  type PlanRow,
  type SiteRow,
} from '@sparkytalk/shared';
import { useRouter } from 'expo-router';
import { ChevronRight, ListChecks, LogOut, MapPin, Navigation } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import { LeftoverReminder } from '@/components/materials';
import { Badge, Button, Card, Empty, RoundButton, SiteDot, T } from '@/components/ui';
import { useMyDay } from '@/lib/data';
import { syncGeofences } from '@/lib/geofence';
import { C } from '@/lib/theme';
import { checkIn, checkOut, staysOf } from '@/lib/visits';

/** Opens the maps app with directions; nothing to open for a site without address or position. */
export function directionsUrl(site: Pick<SiteRow, 'location' | 'officialAddress'>) {
  const to = site.location ? `${site.location.lat},${site.location.lng}` : site.officialAddress;
  return to ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(to)}` : null;
}

/** The minute hand, for "已经 2 小时 10 分". */
export function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

/** Where I am now, or where I just left with work still open. */
export function WhereAmI({ visits, sites }: { visits: Parameters<typeof staysOf>[0]; sites: SiteRow[] | null }) {
  const router = useRouter();
  const now = nzMinutes(useNow());
  const { stays, current } = staysOf(visits);
  const last = stays.at(-1);
  if (!last) return null;
  const open = () => router.push(`/site/${last.siteId}`);

  if (current) {
    return (
      <Card style={s.here}>
        <View style={s.between}>
          <Badge tone="ink">现在在</Badge>
          <T kind="small">
            {clock(current.start)} 到场，已经 {duration(Math.max(0, now - current.start))}
          </T>
        </View>
        <T kind="title">{current.siteName}</T>
        <View style={s.row}>
          <Button title="更新进度" icon={ListChecks} variant="white" style={s.flex} onPress={open} />
          <Button
            title="离场打卡"
            icon={LogOut}
            style={s.flex}
            onPress={() => checkOut({ id: current.siteId, displayName: current.siteName })}
          />
        </View>
      </Card>
    );
  }
  const site = sites?.find((x) => x.id === last.siteId);
  const finished = site && site.progress.done === site.progress.total;
  return (
    <>
      <LeftoverReminder key={last.siteId} siteId={last.siteId} siteName={last.siteName} />
      {!finished && (
        <Card>
          <View>
            <T kind="heading">{last.siteName} 做到哪了？</T>
            <T kind="small" color="muted">
              {clock(last.start)} 到 {clock(last.end!)}，待了 {duration(last.end! - last.start)}
            </T>
          </View>
          <Button title="更新进度" icon={ListChecks} variant="lime" onPress={open} />
        </Card>
      )}
    </>
  );
}

function JobCard({ row, site, here, been, today }: { row: PlanRow; site?: SiteRow; here: boolean; been?: string; today: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const url = site && directionsUrl(site);
  const what = [row.jobTitle, row.stage && STAGE_LABELS[row.stage].zh].filter((x, i, a) => x && a.indexOf(x) === i);
  return (
    <Card>
      <View style={s.row}>
        <Pressable accessibilityRole="link" style={s.flex} onPress={() => router.push(`/site/${row.siteId}`)}>
          <View style={s.name}>
            <SiteDot siteId={row.siteId} />
            <T kind="heading" style={s.shrink}>
              {row.siteName}
            </T>
            <ChevronRight size={18} color={C.muted} />
          </View>
          <T kind="small" color="muted">
            {site?.officialAddress ?? site?.legalDescription ?? '地址未填写'}
          </T>
        </Pressable>
        {url && <RoundButton icon={Navigation} label={`导航到 ${row.siteName}`} onPress={() => void Linking.openURL(url)} />}
      </View>
      <View style={s.wrap}>
        <Badge tone={row.period === 'day' ? 'neutral' : 'warn'}>{PERIOD_LABELS[row.period].zh}</Badge>
        <T>{what.join('，')}</T>
      </View>
      {row.notes && (
        <T kind="small" color="soft" style={s.note}>
          {row.notes}
        </T>
      )}
      {been && (
        <T kind="small" color="muted">
          今天在场 {been}
        </T>
      )}
      {today && !here && (
        <>
          <Button
            title={busy ? '正在定位…' : been ? '我又到了' : '我到了'}
            icon={MapPin}
            variant={been ? 'secondary' : 'primary'}
            disabled={busy}
            onPress={() => {
              setBusy(true);
              void checkIn({ id: row.siteId, displayName: row.siteName, location: row.siteLocation }).finally(() => setBusy(false));
            }}
          />
          {!row.siteLocation && !been && (
            <T kind="small" color="muted">
              这个工地还没有定位，到场打卡时会一起记下位置
            </T>
          )}
        </>
      )}
    </Card>
  );
}

/** My jobs for a day, with arrival buttons when it is today. */
export function MyJobs({ my, sites, date, hideEmpty }: { my: ReturnType<typeof useMyDay>; sites: SiteRow[] | null; date: string; hideEmpty?: boolean }) {
  const today = date === nzDate();
  const plan = my.day?.plan.filter((p) => p.status === 'planned');
  const planned = today && plan ? plan : null;

  // Follow today's sites only, and again when their number or position changes.
  const places = planned?.map((p) => `${p.siteId}${JSON.stringify(p.siteGeofence ?? p.siteLocation)}`).join();
  useEffect(() => {
    if (planned?.length) void syncGeofences(planned).catch(() => false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places]);

  if (!plan) return null;
  if (!plan.length) {
    if (hideEmpty) return null;
    return (
      <Card>
        <Empty title={today ? '今天没有安排' : `${date === addDays(nzDate(), 1) ? '明天' : '这天'}还没有安排`}>
          {today ? '临时去别的工地，在「工地」里找到它再打卡' : '老板排好以后会显示在这里'}
        </Empty>
      </Card>
    );
  }
  const { stays, current } = staysOf(my.day!.visits);
  return plan.map((row) => (
    <JobCard
      key={row.id}
      row={row}
      site={sites?.find((x) => x.id === row.siteId)}
      today={today}
      here={today && current?.siteId === row.siteId}
      been={
        stays
          .filter((x) => x.siteId === row.siteId)
          .map((x) => `${clock(x.start)}–${x.end === null ? '现在' : clock(x.end)}`)
          .join('、') || undefined
      }
    />
  ));
}

const s = StyleSheet.create({
  here: { backgroundColor: C.lime },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  between: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  name: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  shrink: { flexShrink: 1 },
  flex: { flex: 1 },
  note: { paddingHorizontal: 14, paddingVertical: 9, backgroundColor: C.sunken, borderRadius: 16, overflow: 'hidden' },
});
