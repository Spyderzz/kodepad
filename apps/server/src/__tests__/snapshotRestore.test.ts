import { describe, it, expect } from 'vitest';
import { Y } from '../lib/yjs.js';
import { parseSnapshotBytes } from '../ws/yjsHandler.js';

describe('parseSnapshotBytes — Snapshot Serialization & Restoration', () => {
  it('correctly parses raw hex-encoded Yjs updates from Postgres BYTEA (\\x...)', () => {
    const doc = new Y.Doc();
    doc.getText('code').insert(0, 'console.log("hello world");');
    const update = Y.encodeStateAsUpdate(doc);

    const hexString = '\\x' + Buffer.from(update).toString('hex');
    const parsed = parseSnapshotBytes(hexString);

    expect(parsed).not.toBeNull();
    const restoredDoc = new Y.Doc();
    Y.applyUpdate(restoredDoc, parsed!);
    expect(restoredDoc.getText('code').toString()).toBe('console.log("hello world");');
  });

  it('correctly parses legacy JSON-stringified Buffer representation in BYTEA (\\x7b22...)', () => {
    const doc = new Y.Doc();
    doc.getText('code').insert(0, 'def main():\n    print("python restored")');
    const update = Y.encodeStateAsUpdate(doc);

    // Simulate legacy format: JSON.stringify(Buffer.from(update)) encoded as UTF-8 hex
    const jsonStr = JSON.stringify({ type: 'Buffer', data: Array.from(update) });
    const legacyHex = '\\x' + Buffer.from(jsonStr, 'utf8').toString('hex');

    const parsed = parseSnapshotBytes(legacyHex);
    expect(parsed).not.toBeNull();

    const restoredDoc = new Y.Doc();
    Y.applyUpdate(restoredDoc, parsed!);
    expect(restoredDoc.getText('code').toString()).toBe('def main():\n    print("python restored")');
  });

  it('handles Node Buffer and Array-like inputs', () => {
    const doc = new Y.Doc();
    doc.getText('code').insert(0, 'test buffer input');
    const update = Y.encodeStateAsUpdate(doc);

    // Node Buffer
    const parsedFromBuf = parseSnapshotBytes(Buffer.from(update));
    expect(parsedFromBuf).not.toBeNull();
    const doc2 = new Y.Doc();
    Y.applyUpdate(doc2, parsedFromBuf!);
    expect(doc2.getText('code').toString()).toBe('test buffer input');

    // Object with data array { data: [...] }
    const parsedFromObj = parseSnapshotBytes({ data: Array.from(update) });
    expect(parsedFromObj).not.toBeNull();
    const doc3 = new Y.Doc();
    Y.applyUpdate(doc3, parsedFromObj!);
    expect(doc3.getText('code').toString()).toBe('test buffer input');
  });

  it('returns null safely for null, undefined, or empty inputs without throwing', () => {
    expect(parseSnapshotBytes(null)).toBeNull();
    expect(parseSnapshotBytes(undefined)).toBeNull();
    expect(parseSnapshotBytes('')).toBeNull();
    expect(parseSnapshotBytes(123)).toBeNull();
  });
});
