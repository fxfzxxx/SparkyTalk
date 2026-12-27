import type { Me } from '@sparkytalk/shared';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { readLocal, writeLocal } from '@/lib/local';

const KEY = 'sparkytalk.session';

export interface Session {
  token: string;
  /** companyName is missing right after signing in, until /v1/me answers. */
  user: Omit<Me, 'companyName'> & { companyName?: string };
}

let current: Session | null = null;
const listeners = new Set<() => void>();

// expo-secure-store has no web implementation; the web preview keeps the session in localStorage.
const store =
  Platform.OS === 'web'
    ? {
        getItemAsync: async (k: string) => readLocal<string | null>(k, null),
        setItemAsync: async (k: string, v: string) => writeLocal(k, v),
        deleteItemAsync: async (k: string) => writeLocal(k, null),
      }
    : SecureStore;

export const getSession = () => current;
export const getToken = () => current?.token ?? null;

function set(session: Session | null) {
  current = session;
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

/** The signed-in person; the screen updates when they sign in or out, or the session expires. */
export const useSession = () => useSyncExternalStore(subscribe, getSession, getSession);

/** Restores the saved session; the background geofence task calls this too. */
export async function loadSession(): Promise<Session | null> {
  if (current) return current;
  try {
    const raw = await store.getItemAsync(KEY);
    if (raw) set(JSON.parse(raw) as Session);
  } catch {
    // unreadable: sign in again
  }
  return current;
}

export async function setSession(session: Session | null): Promise<void> {
  set(session);
  if (session) await store.setItemAsync(KEY, JSON.stringify(session));
  else await store.deleteItemAsync(KEY);
}
