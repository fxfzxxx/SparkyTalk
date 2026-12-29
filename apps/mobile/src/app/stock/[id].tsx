import { MATERIAL_UNITS, materialStock, quantityText } from '@sparkytalk/shared';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Screen } from '@/components/screen';
import { Button, Card, Empty, RoundButton, Segmented, T } from '@/components/ui';
import { outbox, useCatalogue, useMaterials, useSites } from '@/lib/data';
import { C } from '@/lib/theme';

type Row = { materialId: string | null; name: string; unit: string; onSite?: number };

const keyOf = (m: { name: string; unit: string }) => `${m.name} ${m.unit}`;
/** People type "12,5" on some keyboards. NaN when it isn't a number. */
const numberOf = (text: string) => Number(text.trim().replace(',', '.'));

/** Record what I brought to a site (`kind=brought`), or what is left there (`kind=left`). */
export default function MaterialScreen() {
  const { id, kind } = useLocalSearchParams<{ id: string; kind: string }>();
  const left = kind === 'left';
  const router = useRouter();
  const sites = useSites();
  const catalogue = useCatalogue();
  const load = useMaterials(id);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [extras, setExtras] = useState<Row[]>([]);
  const [name, setName] = useState('');
  const [unit, setUnit] = useState(MATERIAL_UNITS[0]!);
  const [move, setMove] = useState<'left_on_site' | 'taken_back'>('left_on_site');
  const [source, setSource] = useState<'stock' | 'bought'>('stock');
  const close = () => (router.canGoBack() ? router.back() : router.replace(`/site/${id}`));

  const listed: Row[] = left
    ? materialStock(load.records ?? [])
        .stock.filter((m) => m.onSite > 0)
        .map((m) => ({ materialId: null, name: m.name, unit: m.unit, onSite: m.onSite }))
    : (catalogue.materials ?? []).filter((m) => m.active).map((m) => ({ materialId: m.id, name: m.name, unit: m.unit }));
  const rows = [...listed, ...extras.filter((e) => !listed.some((m) => keyOf(m) === keyOf(e)))];

  const lines = rows.flatMap(({ materialId, name: n, unit: u, ...row }) => {
    const text = amounts[keyOf({ name: n, unit: u })] ?? '';
    const quantity = numberOf(text);
    const filled = text.trim() !== '' && quantity >= 0 && (left || quantity > 0);
    return filled ? [{ materialId, name: n, unit: u, quantity, more: quantity > (row.onSite ?? Infinity) }] : [];
  });
  const invalid = rows.some((r) => {
    const text = amounts[keyOf(r)] ?? '';
    return text.trim() !== '' && !(numberOf(text) >= 0);
  });

  function addExtra() {
    const row = { materialId: null, name: name.trim(), unit };
    if (!row.name) return;
    if (!rows.some((r) => keyOf(r) === keyOf(row))) setExtras([...extras, row]);
    setAmounts({ ...amounts, [keyOf(row)]: amounts[keyOf(row)] ?? '1' });
    setName('');
  }

  function save() {
    outbox.add({
      kind: 'materials',
      siteId: id,
      move: left ? move : 'brought',
      fromStock: source === 'stock',
      lines: lines.map(({ more: _, ...line }) => line),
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
      {!left && (
        <Card>
          <T kind="strong">这些材料从哪来的</T>
          <Segmented
            label="这些材料从哪来的"
            value={source}
            onChange={setSource}
            options={[
              { key: 'stock', label: '库存里拿的' },
              { key: 'bought', label: '新买的' },
            ]}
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
      {rows.length > 0 && (
        <Card>
          {rows.map((r, i) => {
            const key = keyOf(r);
            const text = amounts[key] ?? '';
            const set = (value: string) => setAmounts({ ...amounts, [key]: value });
            // Cable comes in rolls of 100 m; what is left of one is guessed in tens.
            const step = r.unit === '米' ? (left ? 10 : 100) : 1;
            const current = numberOf(text) || 0;
            return (
              <View key={key} style={[s.material, i > 0 && s.divided]}>
                <View style={s.name}>
                  <T kind="strong">{r.name}</T>
                  {r.onSite !== undefined && (
                    <T kind="small" color="muted">
                      记录里有 {quantityText({ quantity: r.onSite, unit: r.unit })}
                    </T>
                  )}
                  {left && text === '' && (
                    <Button title="用完了" variant="secondary" style={s.none} onPress={() => set('0')} />
                  )}
                </View>
                <RoundButton
                  icon={Minus}
                  label={`${r.name} 减 ${step}`}
                  onPress={() => set(String(Math.max(0, current - step)))}
                />
                <View style={s.amount}>
                  <TextInput
                    accessibilityLabel={`${r.name} 数量`}
                    inputMode="decimal"
                    selectTextOnFocus
                    value={text}
                    onChangeText={set}
                    placeholder={left ? '?' : '0'}
                    placeholderTextColor={C.muted}
                    maxLength={7}
                    style={s.input}
                  />
                  <T kind="small" color="muted">
                    {r.unit}
                  </T>
                </View>
                <RoundButton icon={Plus} label={`${r.name} 加 ${step}`} onPress={() => set(String(current + step))} />
              </View>
            );
          })}
        </Card>
      )}
      {lines.some((l) => l.more) && (
        <T kind="small" color="creamText" style={s.hint}>
          {lines.filter((l) => l.more).map((l) => l.name).join('、')} 比记录里的多，可能有人带来没记。可以照实填。
        </T>
      )}
      {left && rows.length > 0 && (
        <Card>
          <T kind="strong">剩下的材料</T>
          <Segmented
            label="剩下的材料"
            value={move}
            onChange={setMove}
            options={[
              { key: 'left_on_site', label: '留在工地' },
              { key: 'taken_back', label: '我带走了' },
            ]}
          />
        </Card>
      )}
      {!left && (
        <Card>
          <T kind="strong">清单里没有的</T>
          <TextInput
            accessibilityLabel="材料名称"
            value={name}
            onChangeText={setName}
            onSubmitEditing={addExtra}
            maxLength={100}
            placeholder="如 感应灯"
            placeholderTextColor={C.muted}
            style={s.newName}
          />
          <Segmented label="单位" value={unit} onChange={setUnit} options={MATERIAL_UNITS.map((u) => ({ key: u, label: u }))} />
          <Button title="加进来" icon={Plus} variant="secondary" disabled={!name.trim()} onPress={addExtra} />
        </Card>
      )}
    </Screen>
  );
}

const s = StyleSheet.create({
  hint: { paddingHorizontal: 6 },
  footer: { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 24, backgroundColor: C.bg },
  material: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 2 },
  divided: { paddingTop: 14, borderTopWidth: 1, borderTopColor: C.line },
  name: { flex: 1, gap: 2 },
  none: { alignSelf: 'flex-start', minHeight: 40, paddingHorizontal: 14, marginTop: 4 },
  amount: { width: 72, alignItems: 'center' },
  input: {
    width: 72,
    height: 44,
    padding: 0,
    fontSize: 18,
    textAlign: 'center',
    color: C.ink,
    backgroundColor: C.sunken,
    borderRadius: 14,
  },
  newName: { height: 48, paddingHorizontal: 16, fontSize: 16, color: C.ink, backgroundColor: C.sunken, borderRadius: 20 },
});
