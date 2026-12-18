import { createApiClient } from '@sparkytalk/shared';
import { fetch as expoFetch } from 'expo/fetch';

import { getToken, setSession } from '@/lib/session';

export const api = createApiClient({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787',
  getToken,
  // Session expired or revoked: forget it so 「我」 shows the login form again.
  onUnauthorized: () => void setSession(null),
  // React Native's own fetch only hands over the body at the end; expo/fetch streams it,
  // so the AI's progress shows while the user waits.
  streamingFetch: expoFetch as unknown as typeof fetch,
});
