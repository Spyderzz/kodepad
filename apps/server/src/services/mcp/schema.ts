/**
 * JSON Schema → Gemini `Schema` conversion.
 *
 * MCP tools advertise real JSON Schema. Gemini's `FunctionDeclaration.parameters`
 * takes Google's `Schema`, an OpenAPI 3.0 subset that rejects most of what a
 * generated JSON Schema carries: `$schema`, `additionalProperties`, `$defs`,
 * `$ref`, `oneOf`, `const`, union `type` arrays. Handing an MCP schema straight
 * to the model is the single most likely way to get a 400 out of
 * `generateContent`, and the error names the request, not the offending property.
 *
 * So this is an allowlist walk, not a filter: anything not explicitly understood
 * is dropped. A tool whose schema degrades to nothing usable becomes a
 * parameterless declaration, which the model can still call — better than a tool
 * it cannot call at all.
 */

import { Type, type Schema } from '@google/genai';

/** Depth and node ceilings. A recursive or hostile schema must not become an unbounded walk. */
const MAX_DEPTH = 8;
const MAX_NODES = 200;

/** `format` values Gemini accepts. Anything else is dropped rather than passed through. */
const ALLOWED_FORMATS = new Set(['int32', 'int64', 'float', 'double', 'date-time', 'enum']);

const TYPE_MAP: Record<string, Type> = {
  string: Type.STRING,
  number: Type.NUMBER,
  integer: Type.INTEGER,
  boolean: Type.BOOLEAN,
  array: Type.ARRAY,
  object: Type.OBJECT,
};

interface JsonSchemaNode {
  type?: unknown;
  description?: unknown;
  title?: unknown;
  enum?: unknown;
  const?: unknown;
  format?: unknown;
  items?: unknown;
  properties?: unknown;
  required?: unknown;
  nullable?: unknown;
  oneOf?: unknown;
  anyOf?: unknown;
  allOf?: unknown;
  $ref?: unknown;
  $defs?: unknown;
  definitions?: unknown;
  [key: string]: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Resolve a local `$ref` against the root document's `$defs`/`definitions`.
 *
 * Only same-document pointers are followed; a remote `$ref` is unresolvable here
 * and the caller drops the property. Cycles are handled by the depth cap rather
 * than by tracking visited pointers, because a schema can legitimately reference
 * the same definition from several places without being cyclic.
 */
function resolveRef(ref: string, root: JsonSchemaNode): JsonSchemaNode | undefined {
  if (!ref.startsWith('#/')) return undefined;
  const parts = ref.slice(2).split('/');
  let node: unknown = root;
  for (const rawPart of parts) {
    // JSON Pointer escapes, in the order the spec requires (~1 before ~0).
    const part = rawPart.replace(/~1/g, '/').replace(/~0/g, '~');
    if (!isRecord(node)) return undefined;
    node = node[part];
  }
  return isRecord(node) ? (node as JsonSchemaNode) : undefined;
}

interface WalkState {
  root: JsonSchemaNode;
  nodes: number;
}

function convert(node: unknown, depth: number, state: WalkState): Schema | undefined {
  if (depth > MAX_DEPTH) return undefined;
  if (state.nodes >= MAX_NODES) return undefined;
  if (!isRecord(node)) return undefined;
  state.nodes += 1;

  const src = node as JsonSchemaNode;

  // `$ref` first: everything else in the node is metadata around the reference.
  if (typeof src.$ref === 'string') {
    const target = resolveRef(src.$ref, state.root);
    if (!target) return undefined;
    const resolved = convert(target, depth + 1, state);
    if (resolved && typeof src.description === 'string') {
      resolved.description = src.description;
    }
    return resolved;
  }

  // Gemini has no union type. `oneOf`/`anyOf` collapse to the first branch that
  // converts — deterministic, and it keeps the tool callable. A schema-faithful
  // union would need `anyOf` support that Gemini applies inconsistently inside
  // function declarations.
  for (const key of ['oneOf', 'anyOf'] as const) {
    const branches = src[key];
    if (Array.isArray(branches)) {
      for (const branch of branches) {
        const converted = convert(branch, depth + 1, state);
        if (converted) {
          if (typeof src.description === 'string' && !converted.description) {
            converted.description = src.description;
          }
          return converted;
        }
      }
      return undefined;
    }
  }

  // `allOf` is an intersection. Merging arbitrary schemas is not something this
  // converter can do faithfully, so the first branch wins and the rest is lost —
  // the model gets a narrower contract than the tool accepts, never a wider one.
  if (Array.isArray(src.allOf)) {
    for (const branch of src.allOf) {
      const converted = convert(branch, depth + 1, state);
      if (converted) return converted;
    }
    return undefined;
  }

  const out: Schema = {};

  // A union `type` array is how JSON Schema spells nullability; Gemini spells it
  // with a flag. Pick the first non-null member as the real type.
  let rawType: string | undefined;
  let nullable = src.nullable === true;
  if (Array.isArray(src.type)) {
    for (const candidate of src.type) {
      if (candidate === 'null') {
        nullable = true;
      } else if (typeof candidate === 'string' && !rawType) {
        rawType = candidate;
      }
    }
  } else if (typeof src.type === 'string') {
    rawType = src.type;
  }

  if (rawType && TYPE_MAP[rawType]) out.type = TYPE_MAP[rawType];
  if (nullable) out.nullable = true;
  if (typeof src.description === 'string') {
    out.description = src.description;
  } else if (typeof src.title === 'string') {
    // Not a description, but better than nothing: for many generated schemas the
    // title is the only prose the model gets about a parameter.
    out.description = src.title;
  }

  // `const` is a one-value enum. Gemini's `enum` is string-only, so a non-string
  // constant is stringified — the model still learns the single legal value.
  if (src.const !== undefined) {
    out.enum = [String(src.const)];
    if (!out.type) out.type = Type.STRING;
  } else if (Array.isArray(src.enum) && src.enum.length > 0) {
    out.enum = src.enum.filter((v) => v !== null).map((v) => String(v));
    if (!out.type) out.type = Type.STRING;
  }

  if (typeof src.format === 'string' && ALLOWED_FORMATS.has(src.format)) {
    out.format = src.format;
  }

  if (out.type === Type.ARRAY) {
    const items = convert(src.items, depth + 1, state);
    // An array with no describable item type is worse than useless: the model
    // will produce something the tool rejects. Fall back to strings, which is
    // what a stringly-typed tool almost always wants.
    out.items = items ?? { type: Type.STRING };
  }

  if (out.type === Type.OBJECT || (!out.type && isRecord(src.properties))) {
    const properties: Record<string, Schema> = {};
    if (isRecord(src.properties)) {
      for (const [name, child] of Object.entries(src.properties)) {
        const converted = convert(child, depth + 1, state);
        if (converted) properties[name] = converted;
      }
    }
    if (Object.keys(properties).length === 0) {
      // No usable properties. Returning an empty object schema makes Gemini
      // reject the declaration, so report "no parameters" instead and let the
      // caller emit a parameterless tool.
      return undefined;
    }
    out.type = Type.OBJECT;
    out.properties = properties;
    if (Array.isArray(src.required)) {
      // A required property the model was never told about is a guaranteed
      // validation failure, so `required` is intersected with what survived.
      const required = src.required.filter(
        (name): name is string => typeof name === 'string' && name in properties,
      );
      if (required.length > 0) out.required = required;
    }
  }

  // Nothing describable survived — no type, no enum, no properties.
  if (!out.type && !out.enum) return undefined;

  return out;
}

/**
 * Convert an MCP tool's `inputSchema` into a Gemini `Schema`.
 *
 * Returns `undefined` when the schema describes no usable parameters, which the
 * caller should treat as "declare this tool without parameters" rather than as an
 * error.
 */
export function toGeminiSchema(jsonSchema: unknown): Schema | undefined {
  if (!isRecord(jsonSchema)) return undefined;
  const root = jsonSchema as JsonSchemaNode;
  return convert(root, 0, { root, nodes: 0 });
}

/**
 * Remove host-injected parameters from a converted schema.
 *
 * Room identity is resolved server-side and injected at call time. Stripping it
 * here means the model has no vocabulary for "read a different room" — the field
 * simply does not exist in the function it is offered. That is a stronger
 * guarantee than validating the argument after the fact.
 */
export function stripInjectedParams(schema: Schema | undefined, injected: string[]): Schema | undefined {
  if (!schema || injected.length === 0) return schema;
  if (!schema.properties) return schema;

  const properties: Record<string, Schema> = {};
  for (const [name, child] of Object.entries(schema.properties)) {
    if (!injected.includes(name)) properties[name] = child;
  }

  if (Object.keys(properties).length === 0) return undefined;

  const required = schema.required?.filter((name) => name in properties);
  return {
    ...schema,
    properties,
    ...(required && required.length > 0 ? { required } : { required: undefined }),
  };
}
