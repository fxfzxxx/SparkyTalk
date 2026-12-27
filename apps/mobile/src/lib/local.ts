import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

const WEB = Platform.OS === 'web';
const key = (name: string) => `sparkytalk.${name}`;
const file = (name: string, copy: 'json' | 'bak') => new File(Paths.document, `${name}.${copy}`);

/** Small JSON files that survive closing the app and losing the connection. */
export function readLocal<T>(name: string, fallback: T): T {
  const sources = WEB
    ? [() => globalThis.localStorage.getItem(key(name))]
    : [() => file(name, 'json').textSync(), () => file(name, 'bak').textSync()];
  for (const read of sources) {
    try {
      const text = read();
      if (text) return JSON.parse(text) as T;
    } catch {
      // not there yet, or cut off halfway: try the copy
    }
  }
  return fallback;
}

export function writeLocal(name: string, value: unknown) {
  const text = JSON.stringify(value);
  if (WEB) {
    try {
      globalThis.localStorage.setItem(key(name), text);
    } catch {
      // No storage in this browser: it then only lasts until the page is closed.
    }
    return;
  }
  // The phone can stop the app in the middle of writing; one of the two is always whole.
  file(name, 'bak').write(text);
  file(name, 'json').write(text);
}
