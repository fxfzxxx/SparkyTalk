import { MATERIAL_UNITS } from '@sparkytalk/shared';
import { Minus, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Button, Card, RoundButton, Segmented, T } from '@/components/ui';
import { C } from '@/lib/theme';

export type Row = { materialId: string | null; name: string; unit: string; hint?: string };
export type Line = { materialId: string | null; name: string; unit: string; quantity: number };

const keyOf = (m: { name: string; unit: string }) => `${m.name} ${m.unit}`;
/** People type "12,5" on some keyboards. NaN when it isn't a number. */
const numberOf = (text: string) => Number(text.trim().replace(',', '.'));

/** Amounts per material, and materials added by hand. When `counting`, zero is an answer too. */
export function useAmounts(listed: Row[], counting: boolean) {
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [extras, setExtras] = useState<Row[]>([]);
  const rows = [...listed, ...extras.filter((e) => !listed.some((m) => keyOf(m) === keyOf(e)))];
  const textOf = (r: Row) => amounts[keyOf(r)] ?? '';
  const lines = rows.flatMap((r): Line[] => {
    const text = textOf(r);
    const quantity = numberOf(text);
    const filled = text.trim() !== '' && quantity >= 0 && (counting || quantity > 0);
    return filled ? [{ materialId: r.materialId, name: r.name, unit: r.unit, quantity }] : [];
  });
  return {
    rows,
    lines,
    counting,
    invalid: rows.some((r) => textOf(r).trim() !== '' && !(numberOf(textOf(r)) >= 0)),
    textOf,
    set: (r: Row, value: string) => setAmounts({ ...amounts, [keyOf(r)]: value }),
    add(name: string, unit: string) {
      const row = { materialId: null, name, unit };
      if (!rows.some((r) => keyOf(r) === keyOf(row))) setExtras([...extras, row]);
      setAmounts({ ...amounts, [keyOf(row)]: amounts[keyOf(row)] ?? '1' });
    },
  };
}
type Amounts = ReturnType<typeof useAmounts>;

/** `expected`: these should be here, so "none left" is one tap. */
export function AmountRows({ rows, form, expected }: { rows: Row[]; form: Amounts; expected?: boolean }) {
  if (!rows.length) return null;
  return (
    <Card>
      {rows.map((r, i) => {
        const text = form.textOf(r);
        // Cable comes in rolls of 100 m; what is left of one is guessed in tens.
        const step = r.unit === '米' ? (form.counting ? 10 : 100) : 1;
        const current = numberOf(text) || 0;
        return (
          <View key={keyOf(r)} style={[s.material, i > 0 && s.divided]}>
            <View style={s.name}>
              <T kind="strong">{r.name}</T>
              {r.hint && (
                <T kind="small" color="muted">
                  {r.hint}
                </T>
              )}
              {expected && text === '' && (
                <Button title="用完了" variant="secondary" style={s.none} onPress={() => form.set(r, '0')} />
              )}
            </View>
            <RoundButton icon={Minus} label={`${r.name} 减 ${step}`} onPress={() => form.set(r, String(Math.max(0, current - step)))} />
            <View style={s.amount}>
              <TextInput
                accessibilityLabel={`${r.name} 数量`}
                inputMode="decimal"
                selectTextOnFocus
                value={text}
                onChangeText={(value) => form.set(r, value)}
                placeholder={form.counting ? '?' : '0'}
                placeholderTextColor={C.muted}
                maxLength={7}
                style={s.input}
              />
              <T kind="small" color="muted">
                {r.unit}
              </T>
            </View>
            <RoundButton icon={Plus} label={`${r.name} 加 ${step}`} onPress={() => form.set(r, String(current + step))} />
          </View>
        );
      })}
    </Card>
  );
}

/** Something that isn't on the list. */
export function AddMaterial({ form }: { form: Amounts }) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState(MATERIAL_UNITS[0]!);
  function add() {
    if (!name.trim()) return;
    form.add(name.trim(), unit);
    setName('');
  }
  return (
    <Card>
      <T kind="strong">清单里没有的</T>
      <TextInput
        accessibilityLabel="材料名称"
        value={name}
        onChangeText={setName}
        onSubmitEditing={add}
        maxLength={100}
        placeholder="如 感应灯"
        placeholderTextColor={C.muted}
        style={s.newName}
      />
      <Segmented label="单位" value={unit} onChange={setUnit} options={MATERIAL_UNITS.map((u) => ({ key: u, label: u }))} />
      <Button title="加进来" icon={Plus} variant="secondary" disabled={!name.trim()} onPress={add} />
    </Card>
  );
}

const s = StyleSheet.create({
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
