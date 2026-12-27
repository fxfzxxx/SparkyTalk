import { Building2, CalendarDays, Sparkles, UserRound, type LucideIcon } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { T } from '@/components/ui';
import { C, MAX_WIDTH } from '@/lib/theme';

export const TABS: { name: string; label: string; icon: LucideIcon }[] = [
  { name: 'index', label: '今天', icon: CalendarDays },
  { name: 'sites', label: '工地', icon: Building2 },
  { name: 'talk', label: 'AI', icon: Sparkles },
  { name: 'me', label: '我', icon: UserRound },
];

export function TabBar({ current, onSelect }: { current: string; onSelect: (name: string) => void }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={[s.bar, { paddingBottom: Math.max(bottom, 10) }]}>
      <View style={s.row} accessibilityRole="tablist">
        {TABS.map(({ name, label, icon: Icon }) => {
          const on = name === current;
          return (
            <Pressable
              key={name}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              aria-selected={on}
              onPress={() => onSelect(name)}
              style={({ pressed }) => [s.tab, on && { backgroundColor: C.ink }, pressed && { opacity: 0.7 }]}>
              <Icon size={20} color={on ? '#ffffff' : C.soft} />
              <T kind="small" style={[s.label, { color: on ? '#ffffff' : C.soft }]}>
                {label}
              </T>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  bar: {
    paddingTop: 8,
    paddingHorizontal: 12,
    backgroundColor: C.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  row: { flexDirection: 'row', gap: 4, width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center' },
  tab: { flex: 1, alignItems: 'center', gap: 1, paddingVertical: 7, borderRadius: 24 },
  label: { fontSize: 12, lineHeight: 16 },
});
