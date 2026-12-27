import { ApiError } from '@sparkytalk/shared';
import { useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import { Logo } from '@/components/logo';
import { Screen } from '@/components/screen';
import { Button, Card, T } from '@/components/ui';
import { api } from '@/lib/api';
import { setSession } from '@/lib/session';
import { C } from '@/lib/theme';

/** Username + password login (temporary, until real auth is chosen, see CLAUDE.md). */
export default function LoginScreen() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function login() {
    if (busy || !username || !password) return;
    setBusy(true);
    setError(null);
    try {
      await setSession(await api.login(username, password));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setError('用户名或密码不对');
      else if (err instanceof ApiError && err.status === 429) setError('尝试次数太多，请 15 分钟后再试');
      else setError('连不上服务器，请稍后再试');
      setBusy(false);
    }
  }

  return (
    <Screen title="登录" action={<Logo />}>
      <Card>
        <View style={s.field}>
          <T kind="small" color="soft">
            用户名
          </T>
          <TextInput
            accessibilityLabel="用户名"
            value={username}
            onChangeText={setUsername}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="username"
            style={s.input}
          />
        </View>
        <View style={s.field}>
          <T kind="small" color="soft">
            密码
          </T>
          <TextInput
            accessibilityLabel="密码"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="current-password"
            style={s.input}
            onSubmitEditing={() => void login()}
          />
        </View>
        {error && (
          <T kind="small" color="red" accessibilityLiveRegion="polite">
            {error}
          </T>
        )}
        <Button title={busy ? '登录中…' : '登录'} disabled={busy || !username || !password} onPress={() => void login()} />
      </Card>
    </Screen>
  );
}

const s = StyleSheet.create({
  field: { gap: 6 },
  input: { minHeight: 48, paddingHorizontal: 16, fontSize: 16, color: C.ink, backgroundColor: C.sunken, borderRadius: 18 },
});
