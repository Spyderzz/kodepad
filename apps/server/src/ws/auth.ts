import { getOrLoadCachedUser } from '../lib/cache.js';
import { verifyToken } from '../services/clerk.js';
import { supabase } from '../services/supabase.js';

export interface ResolvedAuth {
  userId: string | null;
  username: string;
  avatarUrl: string;
}

/**
 * Resolve a WebSocket token once per short cache window.
 *
 * Chat and Yjs connections share this path so a reconnect burst performs one
 * Clerk verification and user lookup per token, even while the first request
 * is still in flight.
 */
export async function resolveAuth(token?: string): Promise<ResolvedAuth> {
  if (!token) {
    return { userId: null, username: 'Spectator', avatarUrl: '' };
  }

  const cached = await getOrLoadCachedUser(token, async () => {
    const payload = await verifyToken(token);
    if (!payload?.sub) return undefined;

    const { data: user } = await supabase
      .from('users')
      .select('id, username, display_name, avatar_url')
      .eq('clerk_id', payload.sub)
      .single();

    if (!user) return undefined;
    return {
      userId: user.id,
      username: user.display_name ?? user.username ?? 'User',
      avatarUrl: user.avatar_url ?? '',
    };
  }).catch(() => undefined);

  return cached
    ? { userId: cached.userId, username: cached.username, avatarUrl: cached.avatarUrl }
    : { userId: null, username: 'Anonymous', avatarUrl: '' };
}
