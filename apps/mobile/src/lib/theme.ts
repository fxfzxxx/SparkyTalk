import { Platform } from 'react-native';

/** Same look as the admin (apps/admin/src/app/globals.css). Light theme only. */
export const C = {
  bg: '#f0eff4',
  surface: '#ffffff',
  sunken: '#f5f4f9',
  track: '#e9e8ee',
  ink: '#121117',
  soft: '#4d4c55',
  muted: '#6f6e78',
  line: '#e9e9ec',
  lime: '#d1f16c',
  limeSoft: '#ecf9c4',
  orange: '#e0a346',
  cream: '#f8f0dd',
  creamText: '#855a10',
  red: '#c84e32',
  redSoft: '#fbe9e4',
  blue: '#b4d3ee',
} as const;

export const MONO = Platform.select({ ios: 'Menlo', web: 'ui-monospace, Menlo, monospace', default: 'monospace' });
/** Keeps lines readable on tablets. */
export const MAX_WIDTH = 640;
