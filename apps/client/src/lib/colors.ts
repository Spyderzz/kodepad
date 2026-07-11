/**
 * Color utilities for Yjs awareness cursors and user identification.
 */

export const AWARENESS_COLORS = [
  '#7c3aed', // violet
  '#2563eb', // blue
  '#059669', // emerald
  '#d97706', // amber
  '#dc2626', // red
  '#0891b2', // cyan
  '#7c2d12', // orange
  '#4f46e5', // indigo
  '#be123c', // rose
  '#0d9488', // teal
  '#9333ea', // purple
  '#ca8a04', // yellow
];

/**
 * Hash a user ID to consistently get the same color.
 */
export function hashUserId(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) {
    hash = ((hash << 5) - hash) + id.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

/**
 * Get a deterministic color for a user based on their ID.
 */
export function getUserColor(userId: string): string {
  return AWARENESS_COLORS[hashUserId(userId) % AWARENESS_COLORS.length];
}
