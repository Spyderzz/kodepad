/**
 * MCP Schema Converter Tests
 *
 * The MCP SDK hands `toGeminiSchema` real JSON Schema (with $schema, $defs, $ref,
 * additionalProperties, oneOf, const, nullable union types). Gemini's
 * `FunctionDeclaration.parameters` is an OpenAPI 3.0 subset that rejects all of
 * those. This test file pins the converter that bridges the two worlds.
 */
import { describe, it, expect } from 'vitest';
import { Type } from '@google/genai';
import { toGeminiSchema, stripInjectedParams } from '../services/mcp/schema.js';

describe('toGeminiSchema', () => {
  it('strips $schema, additionalProperties, and $defs', () => {
    const result = toGeminiSchema({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      type: 'object',
      properties: {
        name: { type: 'string', description: 'A name' },
      },
      required: ['name'],
      additionalProperties: false,
      $defs: { unused: {} },
    });

    expect(result).toBeDefined();
    expect(result!.properties?.name).toEqual({ type: Type.STRING, description: 'A name' });
  });

  it('resolves a $ref into $defs', () => {
    const result = toGeminiSchema({
      type: 'object',
      properties: {
        repo: { $ref: '#/$defs/RepoRef' },
      },
      $defs: {
        RepoRef: {
          type: 'object',
          properties: {
            owner: { type: 'string' },
            name: { type: 'string' },
          },
          required: ['owner', 'name'],
        },
      },
    });

    expect(result).toBeDefined();
    const repo = result!.properties?.repo;
    expect(repo).toBeDefined();
    expect(repo!.type).toBe(Type.OBJECT);
    expect(repo!.properties?.owner).toBeDefined();
    expect(repo!.properties?.name).toBeDefined();
  });

  it('drops a property whose $ref is unresolvable and removes it from required', () => {
    const result = toGeminiSchema({
      type: 'object',
      properties: {
        ok: { type: 'boolean' },
        broken: { $ref: '#/$defs/DoesNotExist' },
      },
      required: ['ok', 'broken'],
    });

    expect(result).toBeDefined();
    expect(result!.properties?.ok).toBeDefined();
    expect(result!.properties?.broken).toBeUndefined();
    expect(result!.required).toEqual(['ok']);
  });

  it('converts a union type array ["string", "null"] to nullable: true', () => {
    const result = toGeminiSchema({
      type: 'object',
      properties: {
        label: { type: ['string', 'null'], description: 'Optional label' },
      },
    });

    expect(result).toBeDefined();
    const label = result!.properties?.label;
    expect(label).toBeDefined();
    expect(label!.type).toBe(Type.STRING);
    expect(label!.nullable).toBe(true);
  });

  it('collapses oneOf to the first usable branch', () => {
    const result = toGeminiSchema({
      oneOf: [
        { type: 'integer', description: 'An integer ID' },
        { type: 'string', description: 'A string name' },
      ],
    });

    // first usable branch is integer
    expect(result).toBeDefined();
    expect(result!.type).toBe(Type.INTEGER);
    expect(result!.description).toBe('An integer ID');
  });

  it('converts const to a single-value enum', () => {
    const result = toGeminiSchema({
      type: 'object',
      properties: {
        mode: { const: 'read-only' },
      },
    });

    expect(result).toBeDefined();
    const mode = result!.properties?.mode;
    expect(mode).toBeDefined();
    expect(mode!.enum).toEqual(['read-only']);
  });

  it('returns undefined for a schema with no usable type, enum, or properties', () => {
    const result = toGeminiSchema({
      $schema: 'https://json-schema.org/draft/2020-12/schema',
      description: 'An object with no type and no properties',
    });

    expect(result).toBeUndefined();
  });

  it('terminates at the depth cap without hanging', () => {
    // Build a deeply nested self-referential schema that exceeds MAX_DEPTH (8).
    // Every property past the cap is dropped, so the outermost object has no
    // usable properties and the converter returns undefined — which is the
    // correct outcome: a tool with no usable parameters is declared without
    // parameters, not with a truncated schema the model can misuse.
    let schema: Record<string, unknown> = { type: 'string' };
    for (let i = 0; i < 15; i++) {
      schema = { type: 'object', properties: { child: schema } };
    }

    // Must not throw or infinite-loop. The result is undefined because the
    // single property is past the depth cap — the test's purpose is to
    // confirm the converter terminates, not that it produces output.
    const result = toGeminiSchema(schema);
    expect(result).toBeUndefined();
  });
});

describe('stripInjectedParams', () => {
  it('removes injected params from the schema and from required', () => {
    const input = {
      type: Type.OBJECT,
      properties: {
        roomNanoid: { type: Type.STRING },
        path: { type: Type.STRING, description: 'File path' },
      },
      required: ['roomNanoid', 'path'],
    };

    const result = stripInjectedParams(input as any, ['roomNanoid']);
    expect(result!.properties?.roomNanoid).toBeUndefined();
    expect(result!.properties?.path).toBeDefined();
    expect(result!.required).toEqual(['path']);
  });

  it('returns undefined when all properties are injected', () => {
    const input = {
      type: Type.OBJECT,
      properties: {
        roomNanoid: { type: Type.STRING },
      },
      required: ['roomNanoid'],
    };

    const result = stripInjectedParams(input as any, ['roomNanoid']);
    expect(result).toBeUndefined();
  });

  it('returns undefined when input is undefined', () => {
    expect(stripInjectedParams(undefined, ['roomNanoid'])).toBeUndefined();
  });

  it('is a no-op when injected list is empty', () => {
    const input = { type: 6, properties: { x: { type: 2 } } };
    expect(stripInjectedParams(input as any, [])).toBe(input);
  });
});
