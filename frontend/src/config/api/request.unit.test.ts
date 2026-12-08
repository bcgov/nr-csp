import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import { ErrorResponse, type User } from 'oidc-client-ts';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { isSafeToReload } from '@/config/releaseUpdate';
import * as sessionExpiredSignal from '@/context/auth/sessionExpiredSignal';
import { env } from '@/env';
import { getOidcUser } from '@/service/oidc-service';

import { apiClient } from './request';

import type * as OidcService from '@/service/oidc-service';

vi.mock('@/service/oidc-service', async (importOriginal) => ({
  AUTH_CALLBACK_PATH: '/authCallback',
  getOidcUser: vi.fn(),
  hasSignOutStarted: () => false,
  isRenewingToken: () => false,
  isSessionEnded: (await importOriginal<typeof OidcService>()).isSessionEnded,
}));
vi.mock('@/env', () => ({ env: { mockUser: false } }));

vi.mock('@/context/auth/sessionExpiredSignal', () => ({
  emitSessionExpired: vi.fn(),
}));

const mockGetOidcUser = vi.mocked(getOidcUser);
const mockEmitSessionExpired = vi.mocked(sessionExpiredSignal.emitSessionExpired);

// Stands in for the network: answers with the Authorization header the request
// interceptors produced, so each test exercises the real interceptor chain.
const adapter = vi.fn((config: InternalAxiosRequestConfig) =>
  Promise.resolve({ data: config.headers.Authorization, status: 200, statusText: 'OK', headers: {}, config }),
);

function sendRequest() {
  return apiClient.get<string | undefined>('/probe', { adapter });
}

describe('apiClient request interceptor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    (env as { mockUser: boolean }).mockUser = false;
  });

  it('sends the access token, not the ID token, as the bearer token', async () => {
    mockGetOidcUser.mockResolvedValue({ access_token: 'access-token', id_token: 'id-token' } as User);

    const response = await sendRequest();

    expect(response.data).toBe('Bearer access-token');
    expect(mockGetOidcUser).toHaveBeenCalledWith();
  });

  it('sends no Authorization header without a signed-in user', async () => {
    mockGetOidcUser.mockResolvedValue(null);

    const response = await sendRequest();

    expect(response.data).toBeUndefined();
  });

  it('bypasses OIDC entirely in mock-user mode', async () => {
    (env as { mockUser: boolean }).mockUser = true;

    const response = await sendRequest();

    expect(response.data).toBeUndefined();
    expect(mockGetOidcUser).not.toHaveBeenCalled();
  });

  describe('mock identity headers', () => {
    const sentHeaders = async () => {
      await sendRequest();
      const { headers } = adapter.mock.calls[0][0];
      return { idp: headers.get('X-Mock-Identity-Provider'), roles: headers.get('X-Mock-Roles') };
    };

    afterEach(() => localStorage.clear());

    it('tells the mock backend which staff role the UI is signed in as', async () => {
      (env as { mockUser: boolean }).mockUser = true;
      localStorage.setItem('csp.mockRole', 'VIEW');

      expect(await sentHeaders()).toEqual({ idp: 'idir', roles: 'CSP_VIEW' });
    });

    it('sends a mock submitter as Business BCeID with client-scoped roles', async () => {
      (env as { mockUser: boolean }).mockUser = true;
      localStorage.setItem('csp.mockRole', 'SUBMITTER');
      localStorage.setItem('csp.mockForestClients', '00000001,00000002');

      expect(await sentHeaders()).toEqual({
        idp: 'bceidbusiness',
        roles: 'CSP_SUBMITTER_FOREST_CLIENT-00000001,CSP_SUBMITTER_FOREST_CLIENT-00000002',
      });
    });

    it('never sends mock headers with real authentication', async () => {
      mockGetOidcUser.mockResolvedValue({ access_token: 'access-token' } as User);
      localStorage.setItem('csp.mockRole', 'SUBMITTER');

      expect(await sentHeaders()).toEqual({ idp: undefined, roles: undefined });
    });
  });

  it('ends the session and does not send the request when SSO rejects the renewal', async () => {
    const rejected = new ErrorResponse({ error: 'invalid_grant' });
    mockGetOidcUser.mockRejectedValue(rejected);

    await expect(sendRequest()).rejects.toBe(rejected);

    expect(mockEmitSessionExpired).toHaveBeenCalledTimes(1);
    expect(adapter).not.toHaveBeenCalled();
  });

  it('keeps the session but fails the request when renewal fails temporarily', async () => {
    const temporary = new TypeError('Failed to fetch');
    mockGetOidcUser.mockRejectedValue(temporary);

    await expect(sendRequest()).rejects.toBe(temporary);

    expect(mockEmitSessionExpired).not.toHaveBeenCalled();
    expect(adapter).not.toHaveBeenCalled();
  });
});

function axiosErrorWithStatus(status: number | undefined): AxiosError {
  const error = new AxiosError('request failed');
  if (status !== undefined) {
    error.response = { status } as AxiosError['response'];
  }
  return error;
}

describe('apiClient response interceptor', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetOidcUser.mockResolvedValue(null);
  });

  it('emits sessionExpired on a real 401 response', async () => {
    const error = axiosErrorWithStatus(401);
    await expect(apiClient.interceptors.response.handlers[0].rejected(error)).rejects.toBe(error);

    expect(mockEmitSessionExpired).toHaveBeenCalledTimes(1);
  });

  it('does not emit sessionExpired on other error statuses', async () => {
    const error = axiosErrorWithStatus(404);
    await expect(apiClient.interceptors.response.handlers[0].rejected(error)).rejects.toBe(error);

    expect(mockEmitSessionExpired).not.toHaveBeenCalled();
  });

  it('does not emit sessionExpired on a response-less network error', async () => {
    const error = axiosErrorWithStatus(undefined);
    await expect(apiClient.interceptors.response.handlers[0].rejected(error)).rejects.toBe(error);

    expect(mockEmitSessionExpired).not.toHaveBeenCalled();
  });

  it('does not emit sessionExpired for a non-axios error', async () => {
    const error = new Error('boom');
    await expect(apiClient.interceptors.response.handlers[0].rejected(error)).rejects.toBe(error);

    expect(mockEmitSessionExpired).not.toHaveBeenCalled();
  });
});

// A reload onto a new release waits while a write is on the wire (config/releaseUpdate).
describe('apiClient writes in flight', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetOidcUser.mockResolvedValue(null);
  });

  /** A network that answers when the test says: `answer(true)` succeeds, `answer(false)` fails. */
  const heldNetwork = () => {
    let answer: (ok: boolean) => void = () => {};
    const adapter = vi.fn(
      (config: InternalAxiosRequestConfig) =>
        new Promise((resolve, reject) => {
          answer = (ok) =>
            ok
              ? resolve({ data: null, status: 200, statusText: 'OK', headers: {}, config })
              : reject(new AxiosError('Request failed', 'ERR_BAD_RESPONSE', config));
        }),
    );
    return { adapter, answer: (ok: boolean) => answer(ok) };
  };

  it.each([
    ['succeeds', true],
    ['fails', false],
  ])('holds a reload while a write is sent, until it %s', async (_outcome, ok) => {
    const network = heldNetwork();
    const write = apiClient.post('/probe', {}, { adapter: network.adapter }).catch(() => undefined);
    await vi.waitFor(() => expect(network.adapter).toHaveBeenCalled());
    expect(isSafeToReload('/inbox')).toBe(false);

    network.answer(ok);
    await write;
    expect(isSafeToReload('/inbox')).toBe(true);
  });

  it('does not hold a reload for a read', async () => {
    const network = heldNetwork();
    const read = apiClient.get('/probe', { adapter: network.adapter });
    await vi.waitFor(() => expect(network.adapter).toHaveBeenCalled());
    expect(isSafeToReload('/inbox')).toBe(true);

    network.answer(true);
    await read;
  });

  it('holds a reload while a write waits for its token, before it is sent', async () => {
    let renewToken: (user: null) => void = () => {};
    mockGetOidcUser.mockReturnValue(new Promise((resolve) => (renewToken = resolve)));
    const network = heldNetwork();
    const write = apiClient.post('/probe', {}, { adapter: network.adapter });
    await vi.waitFor(() => expect(mockGetOidcUser).toHaveBeenCalled());
    expect(network.adapter).not.toHaveBeenCalled();
    expect(isSafeToReload('/inbox')).toBe(false);

    renewToken(null);
    await vi.waitFor(() => expect(network.adapter).toHaveBeenCalled());
    expect(isSafeToReload('/inbox')).toBe(false);
    network.answer(true);
    await write;
    expect(isSafeToReload('/inbox')).toBe(true);
  });

  it('lets a reload go when the token renewal fails, since the write is never sent', async () => {
    const network = heldNetwork();
    mockGetOidcUser.mockRejectedValue(new Error('SSO unreachable'));

    await expect(apiClient.post('/probe', {}, { adapter: network.adapter })).rejects.toThrow('SSO unreachable');
    expect(network.adapter).not.toHaveBeenCalled();
    expect(isSafeToReload('/inbox')).toBe(true);
  });

  it('lets a reload go when a write is cancelled before it is sent', async () => {
    const network = heldNetwork();
    const cancelled = new AbortController();
    cancelled.abort();

    await expect(
      apiClient.post('/probe', {}, { adapter: network.adapter, signal: cancelled.signal }),
    ).rejects.toThrow();
    expect(network.adapter).not.toHaveBeenCalled();
    expect(isSafeToReload('/inbox')).toBe(true);
  });
});

// A write that fails before sending with an error carrying no config is never settled; it must not hold reloads
// for the rest of the tab's life.
describe('apiClient write that never settles', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('stops holding a reload once it is older than the client timeout allows', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-07T12:00:00Z'));
    mockGetOidcUser.mockResolvedValue(null);
    const brokenBody = () => {
      throw new Error('body could not be serialised');
    };

    await expect(apiClient.post('/probe', {}, { transformRequest: [brokenBody] })).rejects.toThrow(
      'body could not be serialised',
    );
    expect(isSafeToReload('/inbox')).toBe(false);

    vi.setSystemTime(new Date('2026-12-07T12:01:31Z'));
    expect(isSafeToReload('/inbox')).toBe(true);
  });
});
