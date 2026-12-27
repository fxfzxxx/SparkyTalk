import { ArrowLeft, CloudOff } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import type { ReactNode, Ref } from 'react';
import { KeyboardAvoidingView, Platform, RefreshControl, ScrollView, StyleSheet, View, type ScrollViewProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { RoundButton, T } from '@/components/ui';
import { useOutbox, type Loaded } from '@/lib/data';
import { C, MAX_WIDTH } from '@/lib/theme';

/** Page frame: title, connection notices, pull to refresh. Pass the data hooks as `loads`. */
export function Screen({
  title,
  subtitle,
  back,
  action,
  loads = [],
  footer,
  children,
  ref,
  ...scroll
}: ScrollViewProps & {
  ref?: Ref<ScrollView>;
  title: string;
  subtitle?: string;
  back?: boolean;
  action?: ReactNode;
  loads?: Loaded[];
  /** Stays above the keyboard and the tab bar. */
  footer?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { waiting } = useOutbox();
  const error = loads.find((l) => l.error)?.error;
  const notice = [error, waiting.length > 0 && `${waiting.length} 条记录存在手机里，有信号就自动上传`]
    .filter(Boolean)
    .join('。');

  return (
    <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        {...scroll}
        ref={ref}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.content, { paddingTop: insets.top + 12 }]}
        refreshControl={
          loads.length ? (
            <RefreshControl
              refreshing={loads.some((l) => l.loading && !l.error)}
              onRefresh={() => loads.forEach((l) => void l.reload())}
            />
          ) : undefined
        }>
        <View style={s.head}>
          {back && (
            <RoundButton
              icon={ArrowLeft}
              label="返回"
              background="surface"
              onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            />
          )}
          <View style={s.flex}>
            <T kind="title" accessibilityRole="header">
              {title}
            </T>
            {subtitle && (
              <T kind="small" color="muted">
                {subtitle}
              </T>
            )}
          </View>
          {action}
        </View>
        {notice !== '' && (
          <View style={s.notice} accessibilityLiveRegion="polite">
            <CloudOff size={16} color={C.creamText} />
            <T kind="small" color="creamText" style={s.flex}>
              {notice}
            </T>
          </View>
        )}
        {children}
      </ScrollView>
      {footer}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.bg },
  content: { width: '100%', maxWidth: MAX_WIDTH, alignSelf: 'center', gap: 12, paddingHorizontal: 14, paddingBottom: 24 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingHorizontal: 4, marginBottom: 2 },
  flex: { flex: 1 },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: C.cream,
    borderRadius: 20,
  },
});
