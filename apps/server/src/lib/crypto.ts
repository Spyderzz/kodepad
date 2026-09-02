/**
 * Crypto Utilities — AES-256-GCM Encryption for BYO API Keys
 *
 * Encrypts and decrypts user-supplied API keys at rest using a 256-bit server master key.
 * Uses authenticated encryption (GCM) with random 96-bit (12-byte) IV per operation.
 */
import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { config } from './config.js';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // 96 bits recommended for GCM

export interface EncryptedPayload {
  iv: string;       // base64
  authTag: string;  // base64
  ciphertext: string; // base64
}

/**
 * Derive a 32-byte Buffer from the configured master key string.
 * If the string is a 64-char hex string, parses it directly; otherwise sha256 hashes it.
 */
function getMasterKeyBuffer(): Buffer {
  const raw = config.ai_keys_master_key || '0000000000000000000000000000000000000000000000000000000000000000';
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, 'hex');
  }
  return createHash('sha256').update(raw, 'utf8').digest();
}

/**
 * Generate a safe display hint for an API key (e.g., "sk-proj...1a2b").
 */
export function deriveKeyHint(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (trimmed.length <= 8) {
    return '****';
  }
  const prefix = trimmed.slice(0, 7);
  const suffix = trimmed.slice(-4);
  return `${prefix}...${suffix}`;
}

/**
 * Encrypt a plaintext API key.
 * Returns the serialized JSON payload and a safe key hint for display.
 */
export function encryptApiKey(apiKey: string): { encrypted_key: string; key_hint: string } {
  const key = getMasterKeyBuffer();
  const iv = randomBytes(IV_LENGTH);

  const cipher = createCipheriv(ALGORITHM, key, iv);
  let ciphertext = cipher.update(apiKey, 'utf8', 'base64');
  ciphertext += cipher.final('base64');
  const authTag = cipher.getAuthTag().toString('base64');

  const payload: EncryptedPayload = {
    iv: iv.toString('base64'),
    authTag,
    ciphertext,
  };

  return {
    encrypted_key: JSON.stringify(payload),
    key_hint: deriveKeyHint(apiKey),
  };
}

/**
 * Decrypt a serialized encrypted key payload back to plaintext.
 */
export function decryptApiKey(encryptedJson: string): string {
  const key = getMasterKeyBuffer();
  const payload: EncryptedPayload = JSON.parse(encryptedJson);

  if (!payload.iv || !payload.authTag || !payload.ciphertext) {
    throw new Error('Invalid encrypted key payload structure');
  }

  const iv = Buffer.from(payload.iv, 'base64');
  const authTag = Buffer.from(payload.authTag, 'base64');

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  let plaintext = decipher.update(payload.ciphertext, 'base64', 'utf8');
  plaintext += decipher.final('utf8');

  return plaintext;
}

/**
 * Redact potential API keys or secrets from text/logs.
 */
export function redactSensitive(text: string): string {
  if (!text) return text;
  // Match common API key formats (sk-..., gsk_..., AIzaSy..., etc.)
  return text
    .replace(/sk-[a-zA-Z0-9_-]{20,}/g, 'sk-***')
    .replace(/gsk_[a-zA-Z0-9_-]{20,}/g, 'gsk_***')
    .replace(/AIzaSy[a-zA-Z0-9_-]{30,}/g, 'AIzaSy***');
}
