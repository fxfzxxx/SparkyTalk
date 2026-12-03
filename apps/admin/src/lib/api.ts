"use client";

import { createApiClient } from "@sparkytalk/shared";

const TOKEN_KEY = "sparkytalk.session";

export function getToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // storage unavailable (private mode); the session just won't survive a reload
  }
}

export const api = createApiClient({
  baseUrl: process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8787",
  getToken,
  onUnauthorized: () => {
    // Session expired or revoked: drop it and show the login form again.
    setToken(null);
    location.reload();
  },
});
