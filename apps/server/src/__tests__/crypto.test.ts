import { describe, it, expect } from 'vitest';
import { encryptApiKey, decryptApiKey, deriveKeyHint, redactSensitive } from '../lib/crypto.js';

describe('crypto utilities', () => {
  it('encrypts and decrypts an API key accurately', () => {
    const rawKey = 'sk-proj-1234567890abcdefghijklmnopqrstuvwxyz';
    const { encrypted_key, key_hint } = encryptApiKey(rawKey);

    expect(encrypted_key).toBeTypeOf('string');
    expect(encrypted_key).not.toContain(rawKey);
    expect(key_hint).toBe('sk-proj...wxyz');

    const decrypted = decryptApiKey(encrypted_key);
    expect(decrypted).toBe(rawKey);
  });

  it('generates different ciphertexts for the same key due to random IV', () => {
    const rawKey = 'AIzaSy1234567890abcdefghij';
    const enc1 = encryptApiKey(rawKey);
    const enc2 = encryptApiKey(rawKey);

    expect(enc1.encrypted_key).not.toBe(enc2.encrypted_key);
    expect(decryptApiKey(enc1.encrypted_key)).toBe(rawKey);
    expect(decryptApiKey(enc2.encrypted_key)).toBe(rawKey);
  });

  it('derives appropriate key hints for various lengths', () => {
    expect(deriveKeyHint('sk-1234567890')).toBe('sk-1234...7890');
    expect(deriveKeyHint('short')).toBe('****');
    expect(deriveKeyHint('gsk_0123456789abcdef')).toBe('gsk_012...cdef');
  });

  it('throws error when decrypting malformed or tampered payload', () => {
    expect(() => decryptApiKey('invalid-json')).toThrow();

    const valid = encryptApiKey('test-key-12345678');
    const parsed = JSON.parse(valid.encrypted_key);
    parsed.ciphertext = 'dGFtcGVyZWQ='; // tampered
    expect(() => decryptApiKey(JSON.stringify(parsed))).toThrow();
  });

  it('redacts sensitive API keys from strings', () => {
    const text = 'Failed with key sk-proj-1234567890abcdef12345 and gsk_abcdef1234567890123456';
    const redacted = redactSensitive(text);
    expect(redacted).not.toContain('sk-proj-1234567890abcdef12345');
    expect(redacted).not.toContain('gsk_abcdef1234567890123456');
    expect(redacted).toContain('sk-***');
    expect(redacted).toContain('gsk_***');
  });
});
