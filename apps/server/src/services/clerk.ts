import { createClerkClient, verifyToken as clerkVerifyToken } from '@clerk/backend';
import { config } from '../lib/config.js';

export const clerkClient = createClerkClient({
  secretKey: config.clerk.secret_key,
});

/**
 * Verify a Clerk JWT and return the decoded claims.
 */
export async function verifyToken(token: string) {
  try {
    const payload = await clerkVerifyToken(token, {
      secretKey: config.clerk.secret_key,
    });
    return payload;
  } catch {
    return null;
  }
}
