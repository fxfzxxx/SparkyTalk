import { STAGE_LABELS, Stage, nzDate, type SiteRow } from '@sparkytalk/shared';
import { useRouter } from 'expo-router';
import { Search } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Badge, Card, Empty, ProgressBar, SiteDot, T } from '@/components/ui';
import { useMyDay, useSites } from '@/lib/data';
import { C } from '@/lib/theme';
import { staysOf } from '@/lib/visits';

/** The stage most rooms are waiting on. */
function mainStage({ progress: { rooms } }: SiteRow) {
  const stage = Stage.options.reduce((a, b) => (rooms[b] > rooms[a] ? b : a));
  return rooms[stage] ? STAGE_LABELS[stage].zh : null;
}

export default function SitesScreen() {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const load = useSites();
  const { day } = useMyDay(nzDate());
  const here = day && staysOf(day.visits).current?.siteId;
  const active = load.sites?.filter((x) => !x.archived);
  const q = query.trim().toLowerCase();
  const shown = active?.filter((x) =>
    [x.displayName, x.officialAddress, x.legalDescription, ...x.aliases].some((t) => t?.toLowerCase().includes(q)),
  );

  return (
    <Screen title="工地" subtitle={active && `${active.length} 个进行中`} loads={[load]}>
      <View style={s.search}>
        <Search size={18} color={C.muted} />
        <TextInput
          accessibilityLabel="找工地"
          value={query}
          onChangeText={setQuery}
          placeholder="名称、地址或别名"
          placeholderTextColor={C.muted}
          autoCorrect={false}
          style={s.input}
        />
      </View>
      {shown?.length === 0 && (
        <Card>
          <Empty title={q ? '没有找到这个工地' : '还没有工地'}>{q ? '换个写法试试' : '在电脑后台新建'}</Empty>
        </Card>
      )}
      {shown?.map((site) => (
        <Pressable key={site.id} accessibilityRole="link" onPress={() => router.push(`/site/${site.id}`)}>
          <Card>
            <View style={s.row}>
              <SiteDot siteId={site.id} />
              <T kind="heading" style={s.flex}>
                {site.displayName}
              </T>
              {here === site.id && <Badge tone="good">我在这</Badge>}
            </View>
            <T kind="small" color="muted">
              {[site.officialAddress ?? site.legalDescription ?? '地址未填写', mainStage(site)].filter(Boolean).join('，')}
            </T>
            <ProgressBar done={site.progress.done} total={site.progress.total} />
          </Card>
        </Pressable>
      ))}
    </Screen>
  );
}

const s = StyleSheet.create({
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
    backgroundColor: C.surface,
    borderRadius: 24,
  },
  input: { flex: 1, minWidth: 0, minHeight: 48, fontSize: 16, color: C.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  flex: { flex: 1 },
});
