/**
 * Anonymous session management.
 * Generates and persists a UUID for anonymous users in localStorage.
 * This ID is used for event tracking and rate limiting — no backend record is created.
 */

const ANONYMOUS_ID_KEY = 'kodepad_anonymous_id';

function generateId(): string {
  // Simple UUID v4 implementation (no dependency)
  const hex = '0123456789abcdef';
  const segments = [8, 4, 4, 4, 12];
  return segments
    .map((len) => {
      let s = '';
      for (let i = 0; i < len; i++) {
        s += hex[Math.floor(Math.random() * 16)];
      }
      return s;
    })
    .join('-');
}

export function getAnonymousId(): string {
  let id = localStorage.getItem(ANONYMOUS_ID_KEY);
  if (!id) {
    id = generateId();
    localStorage.setItem(ANONYMOUS_ID_KEY, id);
  }
  return id;
}

export function clearAnonymousId(): void {
  localStorage.removeItem(ANONYMOUS_ID_KEY);
}
