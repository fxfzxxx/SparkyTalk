/** Stand-in for expo-router: the demo runs inside a frame without an address of its own. */
import { useEffect, useSyncExternalStore } from 'react';

let path = ['/'];
const listeners = new Set<() => void>();
const go = (next: string[]) => {
  path = next;
  listeners.forEach((fn) => fn());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

export const usePath = () => useSyncExternalStore(subscribe, () => path.at(-1)!);
export const router = {
  push: (to: string) => go([...path, to]),
  replace: (to: string) => go([...path.slice(0, -1), to]),
  reset: (to: string) => go([to]),
  back: () => go(path.slice(0, -1)),
  canGoBack: () => path.length > 1,
};
export const useRouter = () => router;
export const useLocalSearchParams = () => {
  const [route, query] = usePath().split('?');
  return { id: route!.split('/')[2] ?? '', ...Object.fromEntries(new URLSearchParams(query)) };
};
export const useFocusEffect = (effect: () => void) => useEffect(effect, [effect]);
