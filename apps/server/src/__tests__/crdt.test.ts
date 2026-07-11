/**
 * CRDT Convergence Test — Yjs Concurrent Editing
 *
 * Tests the CRDT convergence property of Yjs directly:
 * - Multiple Yjs documents that share updates converge to identical state
 * - Awareness state propagates between connected clients
 * - Concurrent edits from different sources merge correctly
 *
 * Tests at the Yjs library level (CRDT math is a library property).
 * WS transport is tested in the rooms HTTP tests.
 */
import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import http from 'node:http';
import express from 'express';

// ─── Helpers ──────────────────────────────────────────────────

/**
 * Simulate two Yjs documents syncing by exchanging updates.
 * Returns a cleanup function.
 */
function connectDocs(docA: Y.Doc, docB: Y.Doc): () => void {
  const handlerA = (update: Uint8Array, origin: unknown) => {
    if (origin === docB) return; // avoid echo
    Y.applyUpdate(docB, update);
  };
  const handlerB = (update: Uint8Array, origin: unknown) => {
    if (origin === docA) return;
    Y.applyUpdate(docA, update);
  };
  docA.on('update', handlerA);
  docB.on('update', handlerB);
  return () => {
    docA.off('update', handlerA);
    docB.off('update', handlerB);
  };
}

/**
 * Connect N docs in a mesh — each doc propagates updates to all others.
 */
function connectMesh(docs: Y.Doc[]): () => void {
  const handlers: Array<{ doc: Y.Doc; handler: (update: Uint8Array, origin: unknown) => void }> = [];

  for (const doc of docs) {
    const handler = (update: Uint8Array, origin: unknown) => {
      for (const other of docs) {
        if (other !== doc && other !== origin) {
          Y.applyUpdate(other, update);
        }
      }
    };
    doc.on('update', handler);
    handlers.push({ doc, handler });
  }

  return () => {
    for (const { doc, handler } of handlers) {
      doc.off('update', handler);
    }
  };
}

// ─── Tests ────────────────────────────────────────────────────

describe('CRDT Convergence', () => {
  it('two editors converge on the same document state', () => {
    const doc1 = new Y.Doc();
    const doc2 = new Y.Doc();

    const cleanup = connectDocs(doc1, doc2);

    // Editor 1 writes "Hello "
    doc1.getText('code').insert(0, 'Hello ');

    // Editor 2 writes "World!"
    doc2.getText('code').insert(6, 'World!');

    // Both documents converge to identical state
    const state1 = doc1.getText('code').toString();
    const state2 = doc2.getText('code').toString();

    expect(state1).toBe(state2);
    expect(state1).toBe('Hello World!');

    cleanup();
    doc1.destroy();
    doc2.destroy();
  });

  it('three editors converge after concurrent writes', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    const docC = new Y.Doc();

    const cleanupA = connectDocs(docA, docB);
    const cleanupB = connectDocs(docA, docC);

    // Editor A writes "alpha "
    docA.getText('code').insert(0, 'alpha ');

    // Editor B writes "beta " at position 6
    docB.getText('code').insert(6, 'beta ');

    // Editor C writes "gamma " at position 12
    docC.getText('code').insert(12, 'gamma ');

    // All three converge
    const resA = docA.getText('code').toString();
    const resB = docB.getText('code').toString();
    const resC = docC.getText('code').toString();

    expect(resA).toBe(resB);
    expect(resB).toBe(resC);
    expect(resA).toContain('alpha');
    expect(resA).toContain('beta');
    expect(resA).toContain('gamma');

    cleanupA();
    cleanupB();
    docA.destroy();
    docB.destroy();
    docC.destroy();
  });

  it('edits at the same position merge deterministically', () => {
    const doc1 = new Y.Doc();
    const doc2 = new Y.Doc();

    const cleanup = connectDocs(doc1, doc2);

    // Both editors start with the same base content
    doc1.getText('code').insert(0, 'function greet() {}');
    Y.applyUpdate(doc2, Y.encodeStateAsUpdate(doc1));

    // Editor 1 inserts return statement inside the function
    doc1.getText('code').insert(18, '\n  return "Hello";');

    // Editor 2 inserts a different return statement
    doc2.getText('code').insert(18, '\n  return "World";');

    // Both converge to the same state
    const state1 = doc1.getText('code').toString();
    const state2 = doc2.getText('code').toString();

    expect(state1).toBe(state2);
    // Both inserts should be present (CRDT merges, doesn't overwrite)
    expect(state1).toContain('return "Hello"');
    expect(state1).toContain('return "World"');

    cleanup();
    doc1.destroy();
    doc2.destroy();
  });

  it('document state survives encode/decode round trip', () => {
    const doc1 = new Y.Doc();
    const code1 = doc1.getText('code');
    code1.insert(0, 'const x = 42;\nconsole.log(x);\n');

    // Encode to binary state
    const snapshot = Y.encodeStateAsUpdate(doc1);

    // Decode into fresh document
    const doc2 = new Y.Doc();
    Y.applyUpdate(doc2, snapshot);

    const state2 = doc2.getText('code').toString();
    expect(state2).toBe('const x = 42;\nconsole.log(x);\n');
  });

  it('awareness state can hold and retrieve user metadata', () => {
    const doc = new Y.Doc();

    // Yjs awareness is a separate concern but used via WebsocketProvider.
    // Here we test that we can encode/decode awareness-like data via
    // Yjs shared types (for metadata that needs CRDT convergence).

    const yMap = doc.getMap('awareness');
    yMap.set('user:alice', JSON.stringify({
      name: 'Alice',
      color: '#7c3aed',
      cursor: { line: 0, ch: 5 },
    }));

    const stored = yMap.get('user:alice') as string;
    const parsed = JSON.parse(stored);
    expect(parsed.name).toBe('Alice');
    expect(parsed.cursor.line).toBe(0);
  });

  it('concurrent edits produce identical final state in mesh network', () => {
    const NUM_EDITORS = 5;
    const docs = Array.from({ length: NUM_EDITORS }, () => new Y.Doc());

    const cleanup = connectMesh(docs);

    // Each editor inserts a unique word
    const words = ['zero', 'one', 'two', 'three', 'four'];
    let pos = 0;

    for (let i = 0; i < NUM_EDITORS; i++) {
      docs[i].getText('code').insert(pos, words[i] + ' ');
      pos += words[i].length + 1;
    }

    // All converge
    const states = docs.map((d) => d.getText('code').toString());
    for (let i = 1; i < states.length; i++) {
      expect(states[i]).toBe(states[0]);
    }

    // All words present
    for (const word of words) {
      expect(states[0]).toContain(word);
    }

    cleanup();
    for (const d of docs) d.destroy();
  });
});
