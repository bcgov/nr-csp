import axios from 'axios';

import { settleWrite, trackWritesInFlight } from '@/config/releaseUpdate';
import { mockAuthHeaders } from '@/context/auth/mockUser';
import { emitSessionExpired } from '@/context/auth/sessionExpiredSignal';
import { env } from '@/env';
import { getOidcUser, isSessionEnded } from '@/service/oidc-service';

export const apiClient = axios.create({
  baseURL: '/api',
  timeout: 60000,
});

apiClient.interceptors.request.use(async (config) => {
  if (env.mockUser) {
    // Local mock auth: tell the backend's mock filter who the UI is signed in as.
    for (const [name, value] of Object.entries(mockAuthHeaders())) config.headers.set(name, value);
    return config;
  }
  try {
    const user = await getOidcUser();
    if (user?.access_token) config.headers.Authorization = `Bearer ${user.access_token}`;
  } catch (error) {
    if (isSessionEnded(error)) emitSessionExpired();
    // This write is never sent, so a reload onto a new release need not wait for it.
    settleWrite(config);
    // Preserve an active user's form on a transient SSO/network error.
    throw error;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error) => {
    // A real 401 from our backend is the one unambiguous signal that the session is
    // actually dead (vs. a transient network/SSO blip) — see RealAuthProvider.
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      emitSessionExpired();
    }
    return Promise.reject(error);
  },
);

// Last, so it counts a write before its token is fetched: a reload onto a new release waits for it.
trackWritesInFlight(apiClient);
