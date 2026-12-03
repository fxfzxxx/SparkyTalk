import { ApiError } from '@sparkytalk/shared';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { StyleSheet, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button } from '@/components/button';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { MaxContentWidth, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { api } from '@/lib/api';
import { getSession, setSession, type Session } from '@/lib/session';

const ROLE_LABEL = { owner: '老板', admin: '管理员', worker: '工人' } as const;

/** Username + password login (temporary, until real auth is chosen — CLAUDE.md). */
export default function MeScreen() {
  const theme = useTheme();
  const [session, setCurrent] = useState<Session | null>(getSession());
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The session can be dropped elsewhere (expired → 401), so re-read it when shown.
  useFocusEffect(useCallback(() => setCurrent(getSession()), []));

  async function login() {
    setBusy(true);
    setError(null);
    try {
      const next = await api.login(username, password);
      await setSession(next);
      setCurrent(next);
      setPassword('');
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setError('用户名或密码不对');
      else if (err instanceof ApiError && err.status === 429) setError('尝试次数太多，请 15 分钟后再试');
      else setError('连不上服务器，请稍后再试');
    } finally {
      setBusy(false);
    }
  }

  async function logout() {
    await api.logout().catch(() => undefined);
    await setSession(null);
    setCurrent(null);
  }

  const inputStyle = [styles.input, { color: theme.text, backgroundColor: theme.backgroundElement }];

  return (
    <ThemedView style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <ThemedText type="subtitle">我</ThemedText>
        {session ? (
          <>
            <ThemedText>
              {session.user.name}（{ROLE_LABEL[session.user.role]}）
            </ThemedText>
            <Button title="退出登录" onPress={() => void logout()} />
          </>
        ) : (
          <>
            <TextInput
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="username"
              placeholder="用户名"
              placeholderTextColor={theme.textSecondary}
              style={inputStyle}
            />
            <TextInput
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              autoComplete="current-password"
              placeholder="密码"
              placeholderTextColor={theme.textSecondary}
              style={inputStyle}
              onSubmitEditing={() => void login()}
            />
            {error && <ThemedText themeColor="danger">{error}</ThemedText>}
            <Button
              title={busy ? '登录中…' : '登录'}
              onPress={() => void login()}
              disabled={busy || !username || !password}
            />
          </>
        )}
        <ThemedText type="small" themeColor="textSecondary">
          位置说明：只在今天安排的工地记录到场和离场，不做全天定位。
        </ThemedText>
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, flexDirection: 'row', justifyContent: 'center' },
  safeArea: { flex: 1, maxWidth: MaxContentWidth, padding: Spacing.three, gap: Spacing.three },
  input: { borderRadius: Spacing.two, padding: Spacing.three, fontSize: 16 },
});
