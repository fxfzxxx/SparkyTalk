import { clock, nzDate, shortDate, siteProgressTotals } from '@sparkytalk/shared';
import { useLocalSearchParams } from 'expo-router';
import { LogOut, MapPin, Navigation, Send } from 'lucide-react-native';
import { useState } from 'react';
import { Linking, StyleSheet, TextInput, View } from 'react-native';

import { SiteMaterialsCard } from '@/components/materials';
import { directionsUrl } from '@/components/my-day';
import { Screen } from '@/components/screen';
import { StageProgress } from '@/components/stage-progress';
import { Button, Card, Empty, ProgressBar, RoundButton, StatusPicker, T } from '@/components/ui';
import { outbox, useCatalogue, usePlaces, useMaterials, useMyDay, useProgress, useSites } from '@/lib/data';
import { C } from '@/lib/theme';
import { checkIn, checkOut, staysOf } from '@/lib/visits';

export default function SiteScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const sites = useSites();
  const load = useProgress(id);
  const mine = useMyDay(nzDate());
  const materials = useMaterials(id);
  // Keeps the list on the phone, for recording without a signal.
  useCatalogue();
  usePlaces();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const site = sites.sites?.find((x) => x.id === id);
  const { progress } = load;

  if (!site) {
    return (
      <Screen back title="工地" loads={[sites]}>
        {sites.sites && (
          <Card>
            <Empty title="找不到这个工地">可能已经被删除，回到列表看看</Empty>
          </Card>
        )}
      </Screen>
    );
  }
  const { stays, current } = staysOf(mine.day?.visits ?? []);
  const here = current?.siteId === id ? current : null;
  const last = stays.filter((x) => x.siteId === id).at(-1);
  const url = directionsUrl(site);
  const totals = progress ? siteProgressTotals(site, progress.rooms.filter((c) => c.status === 'done')) : site.progress;

  return (
    <Screen
      back
      title={site.displayName}
      subtitle={site.officialAddress ?? site.legalDescription ?? '地址未填写'}
      loads={[load, sites, mine, materials]}
      action={url && <RoundButton icon={Navigation} label="导航" background="surface" onPress={() => void Linking.openURL(url)} />}>
      <Card style={here ? { backgroundColor: C.lime } : undefined}>
        <ProgressBar done={totals.done} total={totals.total} />
        {here ? (
          <Button title={`离场打卡（${clock(here.start)} 到场）`} icon={LogOut} onPress={() => checkOut(site)} />
        ) : (
          <>
            {last && (
              <T kind="small" color="muted">
                今天在场 {clock(last.start)}–{clock(last.end!)}
              </T>
            )}
            <Button
              title={busy ? '正在定位…' : last ? '我又到了' : '我到了'}
              icon={MapPin}
              variant={last ? 'secondary' : 'primary'}
              disabled={busy}
              onPress={() => {
                setBusy(true);
                void checkIn(site).finally(() => setBusy(false));
              }}
            />
          </>
        )}
      </Card>

      {materials.records && (
        <SiteMaterialsCard siteId={id} records={materials.records} leaving={!here && !!last} />
      )}

      {progress && <StageProgress key={site.id} site={site} progress={progress} />}

      {site.items.length > 0 && (
        <Card>
          <T kind="heading">工作项</T>
          {site.items.map((item) => (
            <View key={item.id} style={s.item}>
              <T kind="strong">
                {item.name}
                {item.remainingDays ? <T kind="small" color="muted">{`  还要 ${item.remainingDays} 天`}</T> : null}
              </T>
              <StatusPicker
                label={item.name}
                value={item.status}
                onChange={(status) => {
                  if (status !== item.status) outbox.add({ kind: 'item', siteId: id, itemId: item.id, input: { status } });
                }}
              />
            </View>
          ))}
        </Card>
      )}

      <Card>
        <T kind="heading">备注</T>
        <View style={s.noteRow}>
          <TextInput
            accessibilityLabel="写备注"
            multiline
            value={note}
            onChangeText={setNote}
            maxLength={2000}
            placeholder="材料没到、客户要加插座…"
            placeholderTextColor={C.muted}
            style={s.input}
          />
          <Button
            title="发送"
            icon={Send}
            disabled={!note.trim()}
            onPress={() => {
              outbox.add({ kind: 'note', siteId: id, note: note.trim() });
              setNote('');
            }}
          />
        </View>
        {progress?.notes.map((n) => (
          <View key={n.id} style={s.note}>
            <T>{n.note}</T>
            <T kind="small" color="muted">
              {n.createdByName}，{shortDate(nzDate(new Date(n.createdAt)))}
            </T>
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  item: { gap: 8 },
  noteRow: { gap: 8 },
  input: {
    minHeight: 76,
    padding: 14,
    fontSize: 16,
    lineHeight: 22,
    textAlignVertical: 'top',
    color: C.ink,
    backgroundColor: C.sunken,
    borderRadius: 20,
  },
  note: { gap: 2, paddingTop: 12, borderTopWidth: 1, borderTopColor: C.line },
});
