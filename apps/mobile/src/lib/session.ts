import type { Me } from '@sparkytalk/shared';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'sparkytalk.session';

export interface Session {
  token: string;
  user: Me;
}

let current: Session | null = null;

// expo-secure-store has no web implementation; the web preview keeps the session in localStorage.
const store =
  Platform.OS === 'web'
    ? {
        getItemAsync: async (k: string) => globalThis.localStorage?.getItem(k) ?? null,
        setItemAsync: async (k: string, v: string) => globalThis.localStorage?.setItem(k, v),
        deleteItemAsync: async (k: string) => globalThis.localStorage?.removeItem(k),
      }
    : SecureStore;

export function getSession(): Session | null {
  return current;
}

export function getToken(): string | null {
  return current?.token ?? null;
}

/** Restores the saved session; the background geofence task calls this too. */
export async function loadSession(): Promise<Session | null> {
  const raw = await store.getItemAsync(KEY);
  try {
    current = raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    current = null;
  }
  return current;
}

export async function setSession(session: Session | null): Promise<void> {
  current = session;
  if (session) await store.setItemAsync(KEY, JSON.stringify(session));
  else await store.deleteItemAsync(KEY);
}
