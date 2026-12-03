import { createApiClient } from '@sparkytalk/shared';

import { getToken, setSession } from '@/lib/session';

export const api = createApiClient({
  baseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:8787',
  getToken,
  // Session expired or revoked: forget it so 「我」 shows the login form again.
  onUnauthorized: () => void setSession(null),
});
