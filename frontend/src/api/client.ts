// The frontend ONLY talks to our own backend (keys stay server-side).
import type { GeocodeResponse, GeocodeResult, LocationResponse } from '@vantage/shared';
import type { AuthResponse, AuthUser, Favorite, Profile, RandomLocation } from '../types';

export class ApiError extends Error {
  status: number;
  /** Field-level messages from 400 responses, e.g. { password: ["..."] } (see zod `flatten().fieldErrors`). */
  details?: Record<string, string[]>;
  constructor(status: number, message: string, details?: Record<string, string[]>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

interface RequestOptions {
  signal?: AbortSignal;
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Sent as JSON. */
  body?: unknown;
  /** Only for the one-time move of an old stored token into a cookie (POST /api/auth/session). */
  legacyToken?: string;
}

function readDetails(value: unknown): Record<string, string[]> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const out: Record<string, string[]> = {};
  for (const [key, messages] of Object.entries(value as Record<string, unknown>)) {
    if (Array.isArray(messages)) out[key] = messages.filter((m): m is string => typeof m === 'string');
  }
  return Object.keys(out).length ? out : undefined;
}

/**
 * Sessions are HttpOnly cookies (SPEC 3.7): the browser sends them by itself. Every change
 * (POST/PUT/DELETE) also needs a fresh CSRF token from GET /api/auth/csrf, which proves the
 * request came from our own page. `X-Auth-Mode: cookie` tells login to set the cookie.
 */
async function request<T>(path: string, { signal, method, body, legacyToken }: RequestOptions = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (method && method !== 'GET') {
    const { csrfToken } = await request<{ csrfToken: string }>('/api/auth/csrf', { signal });
    headers['X-CSRF-Token'] = csrfToken;
    headers['X-Auth-Mode'] = 'cookie';
  }
  if (legacyToken) headers.Authorization = `Bearer ${legacyToken}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(path, {
    method,
    headers,
    signal,
    credentials: 'same-origin',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    // Backend errors look like { error: "message", details?: { field: [..] } }.
    let message = `Request failed (${res.status})`;
    let details: Record<string, string[]> | undefined;
    try {
      const parsed = (await res.json()) as { error?: unknown; details?: unknown };
      if (typeof parsed.error === 'string') message = parsed.error;
      details = readDetails(parsed.details);
    } catch {
      /* body wasn't JSON */
    }
    throw new ApiError(res.status, message, details);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function geocode(query: string, signal?: AbortSignal): Promise<GeocodeResult[]> {
  const data = await request<GeocodeResponse>(`/api/geocode?q=${encodeURIComponent(query)}`, { signal });
  return data.results;
}

/** All dashboard modules for a point (backend snaps it to a grid cell and caches). */
export function getLocation(lat: number, lng: number, signal?: AbortSignal): Promise<LocationResponse> {
  return request<LocationResponse>(`/api/location?lat=${lat}&lng=${lng}`, { signal });
}

export function getRandomLocation(signal?: AbortSignal): Promise<RandomLocation> {
  return request<RandomLocation>('/api/random', { signal });
}

export async function getFavorites(signal?: AbortSignal): Promise<Favorite[]> {
  const data = await request<{ favorites: Favorite[] }>('/api/favorites', { signal });
  return data.favorites;
}

export interface NewFavorite {
  label: string;
  latitude: number;
  longitude: number;
  country?: string | null;
  city?: string | null;
}

/** POST /api/favorites -> { favorite } (201). */
export async function createFavorite(favorite: NewFavorite): Promise<Favorite> {
  const data = await request<{ favorite: Favorite }>('/api/favorites', { method: 'POST', body: favorite });
  return data.favorite;
}

export function deleteFavorite(id: number): Promise<void> {
  return request<void>(`/api/favorites/${id}`, { method: 'DELETE' });
}

/** Cookie-mode login: sets the session cookie and returns { user, csrfToken }. 401 = wrong email or password. */
export function login(email: string, password: string, signal?: AbortSignal): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/login', { method: 'POST', body: { email, password }, signal });
}

/**
 * POST /api/auth/register -> { user } (201). The backend does NOT return a token here, so
 * callers that want the user signed in must call `login` afterwards. 409 = email already used.
 */
export function register(username: string, email: string, password: string, signal?: AbortSignal): Promise<{ user: AuthUser }> {
  return request<{ user: AuthUser }>('/api/auth/register', { method: 'POST', body: { username, email, password }, signal });
}

/** GET /api/profile -> the signed-in user's account. */
export async function getProfile(signal?: AbortSignal): Promise<Profile> {
  const data = await request<{ user: Profile }>('/api/profile', { signal });
  return data.user;
}

export interface ProfileChanges {
  username?: string;
  email?: string;
  /** Required when changing the email or the password. */
  currentPassword?: string;
  newPassword?: string;
}

/** PUT /api/profile. 400 = invalid field (see `details`), 403 = wrong current password, 409 = email taken. */
export async function updateProfile(changes: ProfileChanges): Promise<Profile> {
  const data = await request<{ user: Profile }>('/api/profile', { method: 'PUT', body: changes });
  return data.user;
}

/** GET /api/auth/session -> who is signed in, from the session cookie. 401 = guest. */
export function getSession(signal?: AbortSignal): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/session', { signal });
}

/** One-time move of a token stored by an older build into a session cookie. */
export function exchangeLegacySession(legacyToken: string, signal?: AbortSignal): Promise<AuthResponse> {
  return request<AuthResponse>('/api/auth/session', { method: 'POST', legacyToken, signal });
}

/** POST /api/auth/logout -> 204; the server clears the session cookie. */
export function logout(): Promise<void> {
  return request<void>('/api/auth/logout', { method: 'POST' });
}
