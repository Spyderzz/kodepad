import { createClient } from '@supabase/supabase-js';
import { config } from '../lib/config.js';
import { logger } from '../lib/logger.js';

export const supabase = createClient(config.supabase.url, config.supabase.service_role_key, {
  auth: {
    autoRefreshToken: false,
    persistSession: false,
  },
});

// Anon client for public operations
export const supabaseAnon = createClient(config.supabase.url, config.supabase.anon_key);

export async function checkDbConnection(): Promise<boolean> {
  try {
    const { error } = await supabase.from('users').select('id').limit(1);
    if (error) {
      logger.error('Database connection check failed', { error: error.message });
      return false;
    }
    return true;
  } catch (err) {
    logger.error('Database connection check threw', { error: (err as Error).message });
    return false;
  }
}
