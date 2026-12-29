import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { api } from '@/lib/api';
import { outbox } from '@/lib/data';
// Registers the background geofence task; must be imported at startup.
import '@/lib/geofence';
import { getSession, loadSession, setSession, useSession } from '@/lib/session';
import { C } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

const RETRY_MS = 30_000;

export default function RootLayout() {
  const session = useSession();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void loadSession().finally(() => {
      setReady(true);
      void SplashScreen.hideAsync();
    });
    // Waiting records go out when the app comes back to the front, and every so often.
    const retry = setInterval(() => void outbox.flush(), RETRY_MS);
    const front = AppState.addEventListener('change', (state) => {
      if (state === 'active') void outbox.flush();
    });
    return () => {
      clearInterval(retry);
      front.remove();
    };
  }, []);

  // Name, role and company can have changed since the last time.
  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    void outbox.flush();
    api.me().then(
      (user) => {
        if (getSession()?.token === token) void setSession({ token, user });
      },
      () => undefined, // no connection: keep what we know
    );
  }, [token]);

  if (!ready) return null;
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }}>
        <Stack.Protected guard={!!session}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="site/[id]" />
          <Stack.Screen name="stock/[id]" />
          <Stack.Screen name="count/[id]" />
        </Stack.Protected>
        <Stack.Protected guard={!session}>
          <Stack.Screen name="login" />
        </Stack.Protected>
      </Stack>
    </>
  );
}
