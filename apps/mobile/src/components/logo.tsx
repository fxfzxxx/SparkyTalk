import { StyleSheet, View } from 'react-native';

import { C } from '@/lib/theme';

export function Logo({ size = 44 }: { size?: number }) {
  const dot = { width: size * 0.22, height: size * 0.22, borderRadius: size * 0.06 };
  return (
    <View aria-hidden style={[s.box, { width: size, height: size, borderRadius: size * 0.28, gap: size * 0.1, padding: size * 0.23 }]}>
      {['#dcdbe4', C.lime, '#dcdbe4', '#dcdbe4'].map((color, i) => (
        <View key={i} style={[dot, { backgroundColor: color }]} />
      ))}
    </View>
  );
}

const s = StyleSheet.create({ box: { flexDirection: 'row', flexWrap: 'wrap', backgroundColor: C.ink } });
