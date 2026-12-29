import { SITE_COLORS, siteColorIndex, type ProgressStatus } from '@sparkytalk/shared';
import type { LucideIcon } from 'lucide-react-native';
import { useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextProps,
  type ViewStyle,
} from 'react-native';

import { C, MONO } from '@/lib/theme';

const TEXT = StyleSheet.create({
  title: { fontSize: 26, lineHeight: 33, fontWeight: '500', letterSpacing: -0.4 },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '500' },
  strong: { fontSize: 16, lineHeight: 22, fontWeight: '500' },
  body: { fontSize: 16, lineHeight: 23 },
  small: { fontSize: 14, lineHeight: 20 },
  number: { fontSize: 32, lineHeight: 38, fontWeight: '500', letterSpacing: -0.8 },
  mono: { fontSize: 13, lineHeight: 18, fontFamily: MONO },
});

export function T({
  kind = 'body',
  color = 'ink',
  style,
  ...rest
}: TextProps & { kind?: keyof typeof TEXT; color?: keyof typeof C }) {
  return <Text style={[TEXT[kind], { color: C[color] }, style]} {...rest} />;
}

const BUTTON = {
  primary: { background: C.ink, text: '#ffffff' },
  secondary: { background: C.track, text: C.ink },
  white: { background: C.surface, text: C.ink },
  lime: { background: C.lime, text: C.ink },
} as const;

/** 48 high: comfortable with work gloves off, and one thumb. */
export function Button({
  title,
  icon: Icon,
  variant = 'primary',
  disabled,
  onPress,
  style,
}: {
  title: string;
  icon?: LucideIcon;
  variant?: keyof typeof BUTTON;
  disabled?: boolean;
  onPress: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = BUTTON[variant];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.button,
        { backgroundColor: colors.background, opacity: disabled ? 0.4 : 1 },
        pressed && s.pressed,
        style,
      ]}>
      {Icon && <Icon size={18} color={colors.text} />}
      <Text style={[TEXT.strong, { color: colors.text }]} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Icon only; `label` is read out by screen readers. */
export function RoundButton({
  icon: Icon,
  label,
  onPress,
  background = 'sunken',
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  background?: 'sunken' | 'surface';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      style={({ pressed }) => [s.round, { backgroundColor: C[background] }, pressed && s.pressed]}>
      <Icon size={19} color={C.ink} />
    </Pressable>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Rise>
      <View style={[s.card, style]}>{children}</View>
    </Rise>
  );
}

const TONES = {
  neutral: { background: C.sunken, text: C.soft },
  good: { background: C.lime, text: C.ink },
  warn: { background: C.cream, text: C.creamText },
  bad: { background: C.redSoft, text: C.red },
  ink: { background: C.ink, text: '#ffffff' },
} as const;
export type Tone = keyof typeof TONES;

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: ReactNode }) {
  return (
    <View style={[s.badge, { backgroundColor: TONES[tone].background }]}>
      <Text style={[TEXT.small, { color: TONES[tone].text }]}>{children}</Text>
    </View>
  );
}

/** One choice out of a few; the current one is black. */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
  label: string;
}) {
  return (
    <View style={s.segmented} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            accessibilityLabel={`${label} ${o.label}`}
            onPress={() => onChange(o.key)}
            style={({ pressed }) => [s.segment, on && { backgroundColor: C.ink }, pressed && s.pressed]}>
            <Text style={[TEXT.small, { color: on ? '#ffffff' : C.soft, fontWeight: '500' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Like Segmented, for longer or more choices: they wrap onto the next line. */
export function Choices({
  options,
  value,
  onChange,
  label,
}: {
  options: { key: string; label: string }[];
  value: string;
  onChange: (key: string) => void;
  label: string;
}) {
  return (
    <View style={s.choices} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            aria-checked={on}
            accessibilityLabel={`${label} ${o.label}`}
            onPress={() => onChange(o.key)}
            style={({ pressed }) => [s.choice, on && { backgroundColor: C.ink }, pressed && s.pressed]}>
            <Text style={[TEXT.small, { color: on ? '#ffffff' : C.soft, fontWeight: '500' }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const STATUSES: { key: ProgressStatus; label: string }[] = [
  { key: 'not_started', label: '没开始' },
  { key: 'in_progress', label: '在做' },
  { key: 'done', label: '完成' },
];
export function StatusPicker(props: { label: string; value: ProgressStatus; onChange: (v: ProgressStatus) => void }) {
  return <Segmented options={STATUSES} {...props} />;
}

export function ProgressBar({ done, total }: { done: number; total: number }) {
  const percent = total ? Math.round((done / total) * 100) : 0;
  const [width] = useState(() => new Animated.Value(0));
  useEffect(() => {
    animate(width, percent, 600);
  }, [width, percent]);
  return (
    <View style={s.barRow}>
      <View style={s.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: percent }}>
        <Animated.View
          style={[s.barFill, { width: width.interpolate({ inputRange: [0, 100], outputRange: ['0%', '100%'] }) }]}
        />
      </View>
      <T kind="small" style={s.percent}>
        {percent}%
      </T>
    </View>
  );
}

/** "Mike Brown" → MB, "张伟" → 伟. */
function initials(name: string) {
  const words = name.trim().split(/\s+/);
  if (/[\u4e00-\u9fff]/.test(name)) return [...name.trim()].at(-1)!;
  return (words[0]![0]! + (words.length > 1 ? words.at(-1)![0]! : '')).toUpperCase();
}

export function Avatar({ name }: { name: string }) {
  return (
    <View style={s.avatar} aria-hidden>
      <T kind="small" style={{ fontWeight: '500' }}>
        {initials(name)}
      </T>
    </View>
  );
}

/** The site's own colour, the same as in the admin. */
export function SiteDot({ siteId }: { siteId: string }) {
  return <View aria-hidden style={[s.siteDot, { backgroundColor: SITE_COLORS[siteColorIndex(siteId)] }]} />;
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <View style={s.empty}>
      <T kind="strong">{title}</T>
      {children && (
        <T kind="small" color="muted" style={{ textAlign: 'center' }}>
          {children}
        </T>
      )}
    </View>
  );
}

let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled().then((v) => (reduceMotion = v), () => undefined);
AccessibilityInfo.addEventListener('reduceMotionChanged', (v) => (reduceMotion = v));

function animate(value: Animated.Value, toValue: number, duration: number, useNativeDriver = false) {
  if (reduceMotion) return value.setValue(toValue);
  Animated.timing(value, { toValue, duration, easing: Easing.out(Easing.cubic), useNativeDriver }).start();
}

/** Short rise and fade when something appears. */
export function Rise({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    animate(shown, 1, 320, true);
  }, [shown]);
  const translateY = shown.interpolate({ inputRange: [0, 1], outputRange: [12, 0] });
  return <Animated.View style={[style, { opacity: shown, transform: [{ translateY }] }]}>{children}</Animated.View>;
}

const s = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 20,
    borderRadius: 24,
  },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.85 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  card: { padding: 18, gap: 14, backgroundColor: C.surface, borderRadius: 28 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 11, paddingVertical: 3, borderRadius: 14 },
  segmented: { flexDirection: 'row', padding: 4, backgroundColor: C.sunken, borderRadius: 24 },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, backgroundColor: C.sunken, borderRadius: 22 },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  bar: { flex: 1, height: 8, overflow: 'hidden', backgroundColor: C.track, borderRadius: 4 },
  barFill: { height: 8, backgroundColor: C.ink, borderRadius: 4 },
  percent: { minWidth: 38, textAlign: 'right' },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: C.sunken,
  },
  siteDot: { width: 14, height: 14, borderRadius: 5 },
  empty: { alignItems: 'center', gap: 4, paddingVertical: 20, paddingHorizontal: 12 },
});
