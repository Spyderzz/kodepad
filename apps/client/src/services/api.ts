/**
 * API client that automatically attaches Clerk session tokens.
 * Handles 401 errors and session refresh.
 */

const API_BASE = '/api/v1';

interface RequestOptions extends RequestInit {
  requireAuth?: boolean;
}

/**
 * Get the current Clerk session token from the global Clerk object.
 * Clerk React SDK stores it on `window.Clerk.session`.
 */
export async function getSessionToken(): Promise<string | null> {
  try {
    const clerk = (window as unknown as Record<string, unknown>).Clerk as
      | { session?: { getToken: (options?: { template?: string }) => Promise<string | null> } }
      | undefined;
    if (clerk?.session) {
      return await clerk.session.getToken();
    }
    return null;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { requireAuth = true, ...fetchOptions } = options;
  const headers = new Headers(fetchOptions.headers);

  // Set content type for non-GET requests with body
  if (fetchOptions.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  // Attach auth token if available
  if (requireAuth) {
    const token = await getSessionToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...fetchOptions,
    headers,
  });

  // Handle empty / non-JSON responses (e.g. 204, proxy stream errors)
  const text = await response.text();
  let body: { success?: boolean; data?: unknown; error?: { code?: string; message?: string } } = {};
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = {};
    }
  }

  if (!response.ok) {
    throw new ApiError(
      response.status,
      body.error?.code ?? 'UNKNOWN_ERROR',
      body.error?.message ?? `Request failed with status ${response.status}`,
    );
  }

  return body.data as T;
}

/**
 * Fetch wrapper — returns the full response object (for GET requests etc.)
 */
export async function apiGet<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return apiFetch<T>(path, { ...options, method: 'GET' });
}

export async function apiPost<T>(path: string, data?: unknown, options: RequestOptions = {}): Promise<T> {
  return apiFetch<T>(path, {
    ...options,
    method: 'POST',
    body: data ? JSON.stringify(data) : undefined,
  });
}

export async function apiPatch<T>(path: string, data?: unknown, options: RequestOptions = {}): Promise<T> {
  return apiFetch<T>(path, {
    ...options,
    method: 'PATCH',
    body: data ? JSON.stringify(data) : undefined,
  });
}

export async function apiDelete<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return apiFetch<T>(path, { ...options, method: 'DELETE' });
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Returns the WebSocket base URL for real-time collaboration.
 * Uses VITE_WS_URL if set; defaults to localhost:3001 in dev/local,
 * and wss://kodepad.onrender.com in production.
 */
export function getWsBase(): string {
  if (import.meta.env.VITE_WS_URL) {
    return (import.meta.env.VITE_WS_URL as string).replace(/\/$/, '');
  }
  const isLocal = typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
  if (isLocal) {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.hostname}:3001`;
  }
  return 'wss://kodepad.onrender.com';
}

