import { defaultPlace, materialStock, quantityText } from '@sparkytalk/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AddMaterial, AmountRows, useAmounts, type Row } from '@/components/amounts';
import { Screen } from '@/components/screen';
import { Button, Card, Choices, Empty, T } from '@/components/ui';
import { outbox, useCatalogue, useMaterials, usePlaces, useSites } from '@/lib/data';
import { useSession } from '@/lib/session';
import { C } from '@/lib/theme';

const BOUGHT = 'bought';
const STAYS = 'stays';

/** Record what I brought to a site (`kind=brought`), or what is left there (`kind=left`). */
export default function MaterialScreen() {
  const { id, kind } = useLocalSearchParams<{ id: string; kind: string }>();
  const left = kind === 'left';
  const router = useRouter();
  const me = useSession()?.user.id;
  const sites = useSites();
  const catalogue = useCatalogue();
  const load = useMaterials(id);
  const { places } = usePlaces();
  const [picked, setPicked] = useState<string | null>(null);
  const close = () => (router.canGoBack() ? router.back() : router.replace(`/site/${id}`));

  const onSite = left ? materialStock(load.records ?? []).stock.filter((m) => m.onSite > 0) : [];
  const listed: Row[] = left
    ? onSite.map((m) => ({ materialId: null, name: m.name, unit: m.unit, hint: `记录里有 ${quantityText({ quantity: m.onSite, unit: m.unit })}` }))
    : (catalogue.materials ?? []).filter((m) => m.active).map((m) => ({ materialId: m.id, name: m.name, unit: m.unit }));
  const form = useAmounts(listed, left);
  const { rows, lines, invalid } = form;
  const more = lines.filter((l) => left && l.quantity > (onSite.find((m) => m.name === l.name && m.unit === l.unit)?.onSite ?? 0));

  // My own van first: that is where it nearly always comes from.
  const mine = defaultPlace(places ?? [], me);
  const known = (places ?? []).filter((p) => p.active).sort((a, b) => Number(b.id === mine?.id) - Number(a.id === mine?.id));
  const choice = picked ?? (left ? STAYS : (mine?.id ?? BOUGHT));

  function save() {
    outbox.add({
      kind: 'materials',
      siteId: id,
      move: !left ? 'brought' : choice === STAYS ? 'left_on_site' : 'taken_back',
      // Not known on this phone yet: the server takes my van or the warehouse.
      placeId: !places && !left ? undefined : choice === STAYS || choice === BOUGHT ? null : choice,
      lines,
    });
    close();
  }

  return (
    <Screen
      back
      title={left ? '还剩多少' : '我带了材料'}
      subtitle={sites.sites?.find((x) => x.id === id)?.displayName}
      loads={left ? [load] : [catalogue]}
      footer={
        <View style={s.footer}>
          <Button
            title={lines.length ? `保存 ${lines.length} 种材料` : left ? '填一下还剩多少' : '填一下带了多少'}
            disabled={!lines.length || invalid}
            onPress={save}
          />
        </View>
      }>
      {!left && places && (
        <Card>
          <T kind="strong">从哪拿的</T>
          <Choices
            label="从哪拿的"
            value={choice}
            onChange={setPicked}
            options={[...known.map((p) => ({ key: p.id, label: p.name })), { key: BOUGHT, label: '新买的' }]}
          />
        </Card>
      )}
      {left && rows.length > 0 && (
        <T kind="small" color="muted" style={s.hint}>
          填现在还剩多少，不是用了多少。用完了点「用完了」，没清点的不用填。
        </T>
      )}
      {left && load.records && !rows.length && (
        <Card>
          <Empty title="这里没有要清点的材料">先记下带来的材料，收工时再来记剩余</Empty>
        </Card>
      )}
      <AmountRows rows={rows} form={form} expected={left} />
      {more.length > 0 && (
        <T kind="small" color="creamText" style={s.hint}>
          {more.map((l) => l.name).join('、')} 比记录里的多，可能有人带来没记。可以照实填。
        </T>
      )}
      {left && rows.length > 0 && (
        <Card>
          <T kind="strong">剩下的材料</T>
          <Choices
            label="剩下的材料"
            value={choice}
            onChange={setPicked}
            options={[{ key: STAYS, label: '留在工地' }, ...known.map((p) => ({ key: p.id, label: `带走，放回${p.name}` }))]}
          />
        </Card>
      )}
      {!left && <AddMaterial form={form} />}
    </Screen>
  );
}

const s = StyleSheet.create({
  hint: { paddingHorizontal: 6 },
  footer: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 24, backgroundColor: C.bg },
});
