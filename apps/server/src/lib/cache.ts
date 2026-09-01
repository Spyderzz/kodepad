/**
 * Short-lived process-local caches for WebSocket admission.
 *
 * The caches deliberately keep their values only briefly: they protect
 * Supabase and Clerk during reconnect bursts without turning access control
 * into eventually-consistent long-lived state. Each loader is single-flight,
 * so a cold cache cannot create a thundering herd of identical requests.
 */
export interface CachedUser {
  userId: string;
  username: string;
  avatarUrl: string;
  expiresAt: number;
}

export interface CachedRoomMeta {
  id: string;
  ownerId: string;
  roomType: string;
  spectatorDelay: number;
  isLive: boolean;
  closedAt: string | null;
  expiresAt: number;
}

export interface CachedRoomAccess {
  role: string | null;
  expiresAt: number;
}

const USER_CACHE_TTL_MS = 60_000;
const ROOM_CACHE_TTL_MS = 15_000;
const ROOM_ACCESS_CACHE_TTL_MS = 15_000;
const MAX_USERS = 5_000;
const MAX_ROOMS = 1_000;
const MAX_ROOM_ACCESS_ENTRIES = 10_000;

const userCache = new Map<string, CachedUser>();
const roomMetaCache = new Map<string, CachedRoomMeta>();
const roomAccessCache = new Map<string, CachedRoomAccess>();

const pendingUserLoads = new Map<string, Promise<CachedUser | undefined>>();
const pendingRoomLoads = new Map<string, Promise<CachedRoomMeta | undefined>>();
const pendingRoomAccessLoads = new Map<string, Promise<CachedRoomAccess | undefined>>();

function getFresh<T extends { expiresAt: number }>(cache: Map<string, T>, key: string): T | undefined {
  const cached = cache.get(key);
  if (!cached) return undefined;
  if (Date.now() >= cached.expiresAt) {
    cache.delete(key);
    return undefined;
  }

  // Refresh insertion order so bounded maps retain the recently-used entries.
  cache.delete(key);
  cache.set(key, cached);
  return cached;
}

function setBounded<T>(cache: Map<string, T>, key: string, value: T, maximumSize: number): void {
  cache.delete(key);
  while (cache.size >= maximumSize) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
  cache.set(key, value);
}

function roomAccessKey(roomNanoid: string, userId: string): string {
  return `${roomNanoid} ${userId}`;
}

export async function getOrLoadCachedUser(
  token: string,
  load: () => Promise<Omit<CachedUser, 'expiresAt'> | undefined>,
): Promise<CachedUser | undefined> {
  const cached = getFresh(userCache, token);
  if (cached) return cached;

  const pending = pendingUserLoads.get(token);
  if (pending) return pending;

  const request = load().then((user) => {
    if (!user) return undefined;
    const entry = { ...user, expiresAt: Date.now() + USER_CACHE_TTL_MS };
    setBounded(userCache, token, entry, MAX_USERS);
    return entry;
  }).finally(() => {
    pendingUserLoads.delete(token);
  });
  pendingUserLoads.set(token, request);
  return request;
}

export async function getOrLoadCachedRoomMeta(
  roomNanoid: string,
  load: () => Promise<Omit<CachedRoomMeta, 'expiresAt'> | undefined>,
): Promise<CachedRoomMeta | undefined> {
  const cached = getFresh(roomMetaCache, roomNanoid);
  if (cached) return cached;

  const pending = pendingRoomLoads.get(roomNanoid);
  if (pending) return pending;

  const request = load().then((room) => {
    if (!room) return undefined;
    const entry = { ...room, expiresAt: Date.now() + ROOM_CACHE_TTL_MS };
    setBounded(roomMetaCache, roomNanoid, entry, MAX_ROOMS);
    return entry;
  }).finally(() => {
    pendingRoomLoads.delete(roomNanoid);
  });
  pendingRoomLoads.set(roomNanoid, request);
  return request;
}

export async function getOrLoadCachedRoomAccess(
  roomNanoid: string,
  userId: string,
  load: () => Promise<{ role: string | null } | undefined>,
): Promise<CachedRoomAccess | undefined> {
  const key = roomAccessKey(roomNanoid, userId);
  const cached = getFresh(roomAccessCache, key);
  if (cached) return cached;

  const pending = pendingRoomAccessLoads.get(key);
  if (pending) return pending;

  const request = load().then((access) => {
    if (!access) return undefined;
    const entry = { ...access, expiresAt: Date.now() + ROOM_ACCESS_CACHE_TTL_MS };
    setBounded(roomAccessCache, key, entry, MAX_ROOM_ACCESS_ENTRIES);
    return entry;
  }).finally(() => {
    pendingRoomAccessLoads.delete(key);
  });
  pendingRoomAccessLoads.set(key, request);
  return request;
}

/** Clear all room-scoped admission data after a room or membership mutation. */
export function invalidateCachedRoom(roomNanoid: string): void {
  roomMetaCache.delete(roomNanoid);
  const prefix = `${roomNanoid} `;
  for (const key of roomAccessCache.keys()) {
    if (key.startsWith(prefix)) roomAccessCache.delete(key);
  }
}

/** Clear room access cache entry for a specific user in a room. */
export function invalidateCachedRoomAccess(roomNanoid: string, userId: string): void {
  const key = roomAccessKey(roomNanoid, userId);
  roomAccessCache.delete(key);
}
