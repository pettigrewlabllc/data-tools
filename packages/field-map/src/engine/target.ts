/**
 * The shape you need, from one of three inputs: a JSON Schema (2020-12 or draft-07, local `$ref` only), an
 * example record (a schema is inferred and shown for confirmation), or a list of column names.
 */
import type { Path, Scalar } from './grammar';
import type { Json } from './json';
import { parseJson } from './json';

export type TargetKind = 'schema' | 'example' | 'columns' | 'typescript';
export type TargetType = 'string' | 'integer' | 'number' | 'boolean';

export interface TargetField {
  id: string;
  context: Path | null;
  path: Path;
  kind: 'scalar' | 'scalar_array' | 'object_array';
  type?: TargetType;
  itemType?: TargetType;
  nullable: boolean;
  required: boolean;
  format?: string;
  enum?: Scalar[];
  pattern?: string;
  minimum?: number;
  maximum?: number;
  multipleOf?: number;
  minLength?: number;
  maxLength?: number;
  description?: string;
}

export interface Target {
  kind: TargetKind;
  /** The JSON Schema output records are validated against; absent for a column list. */
  schema?: Record<string, unknown>;
  draft: '2020-12' | '07' | null;
  fields: TargetField[];
  /** Fields left out, each with the reason (a list inside a list, in v1). */
  skipped?: { id: string; reason: string }[];
}

type S = Record<string, unknown>;

const isObj = (v: unknown): v is S => !!v && typeof v === 'object' && !Array.isArray(v);

function resolveRef(root: S, ref: string): S {
  if (!ref.startsWith('#')) throw new Error(`the schema refers to "${ref}", which is outside this file; only local $ref (starting with #) is read, and nothing is fetched`);
  let cur: unknown = root;
  for (const part of ref.replace(/^#\/?/, '').split('/').filter(Boolean)) {
    const k = decodeURIComponent(part.replace(/~1/g, '/').replace(/~0/g, '~'));
    cur = isObj(cur) ? cur[k] : undefined;
  }
  if (!isObj(cur)) throw new Error(`the schema refers to "${ref}", which isn't in the file`);
  return cur;
}

/** Inline refs and merge allOf, so each node can be read directly. `seen` stops reference cycles. */
function norm(root: S, s: S, seen: string[] = []): S {
  let n = s;
  if (typeof n.$ref === 'string') {
    if (seen.includes(n.$ref)) return {};
    const { $ref, ...rest } = n;
    n = { ...norm(root, resolveRef(root, $ref as string), [...seen, $ref as string]), ...rest };
  }
  if (Array.isArray(n.allOf)) {
    const { allOf, ...rest } = n;
    const parts = (allOf as S[]).map((p) => norm(root, p, seen));
    n = parts.reduce<S>((acc, p) => ({ ...acc, ...p, properties: { ...(acc.properties as S), ...(p.properties as S) }, required: [...((acc.required as string[]) ?? []), ...((p.required as string[]) ?? [])] }), rest);
  }
  for (const key of ['anyOf', 'oneOf'] as const) {
    if (Array.isArray(n[key])) {
      const opts = (n[key] as S[]).map((p) => norm(root, p, seen));
      const nonNull = opts.filter((o) => o.type !== 'null');
      if (nonNull.length === 1) { const { [key]: _, ...rest } = n; n = { ...nonNull[0], ...rest, nullable: nonNull.length < opts.length }; }
    }
  }
  return n;
}

function readType(n: S): { type?: TargetType | 'object' | 'array'; nullable: boolean } {
  const t = n.type;
  const list = Array.isArray(t) ? (t as string[]) : typeof t === 'string' ? [t] : [];
  const nonNull = list.filter((x) => x !== 'null');
  const nullable = list.includes('null') || n.nullable === true || (Array.isArray(n.enum) && n.enum.includes(null));
  let type = nonNull[0] as TargetType | 'object' | 'array' | undefined;
  if (!type && isObj(n.properties)) type = 'object';
  if (!type && n.items) type = 'array';
  if (!type && Array.isArray(n.enum)) {
    const e = (n.enum as unknown[]).filter((x) => x !== null);
    type = e.every((x) => typeof x === 'string') ? 'string' : e.every((x) => Number.isInteger(x)) ? 'integer' : e.every((x) => typeof x === 'number') ? 'number' : undefined;
  }
  return { type, nullable };
}

const rules = (n: S): Partial<TargetField> => {
  const out: Partial<TargetField> = {};
  if (typeof n.format === 'string') out.format = n.format;
  if (Array.isArray(n.enum)) out.enum = (n.enum as Scalar[]).filter((x) => x !== null);
  if (n.const !== undefined) out.enum = [n.const as Scalar];
  for (const k of ['pattern', 'description'] as const) if (typeof n[k] === 'string') out[k] = n[k] as string;
  for (const k of ['minimum', 'maximum', 'multipleOf', 'minLength', 'maxLength'] as const) if (typeof n[k] === 'number') out[k] = n[k] as number;
  return out;
};

function flatten(root: S, node: S, context: Path | null, path: Path, required: boolean, out: TargetField[], depth: number, skipped: { id: string; reason: string }[] = []) {
  const n = norm(root, node);
  const { type, nullable } = readType(n);
  const id = (context ? `${context.join('.')}[]` + (path.length ? '.' : '') : '') + path.join('.');
  if (type === 'object' || (!type && isObj(n.properties))) {
    const req = new Set((n.required as string[]) ?? []);
    for (const [k, child] of Object.entries((n.properties as S) ?? {})) flatten(root, child as S, context, [...path, k], req.has(k), out, depth + 1, skipped);
    return;
  }
  if (type === 'array') {
    const items = isObj(n.items) ? norm(root, n.items as S) : {};
    const it = readType(items);
    if (it.type === 'object' && context === null) {
      out.push({ id: `${id}[]`, context, path, kind: 'object_array', nullable, required, ...rules(n) });
      const req = new Set((items.required as string[]) ?? []);
      for (const [k, child] of Object.entries((items.properties as S) ?? {})) flatten(root, child as S, path, [k], req.has(k), out, depth + 1, skipped);
      return;
    }
    if (it.type === 'object') { skipped.push({ id: `${id}[]`, reason: 'a list inside a list; v1 maps one level of nesting' }); return; }
    out.push({ id: `${id}[]`, context, path, kind: 'scalar_array', itemType: it.type as TargetType | undefined, nullable, required, ...rules(items) });
    return;
  }
  out.push({ id, context, path, kind: 'scalar', type: type as TargetType | undefined, nullable, required, ...rules(n) });
}

export function targetFromSchema(text: string): Target {
  let schema: unknown;
  try { schema = JSON.parse(text); } catch (e) { throw new Error(`the schema isn't JSON: ${(e as Error).message}`); }
  if (!isObj(schema)) throw new Error('a JSON Schema is an object');
  const findRemote = (v: unknown): string | null => {
    if (Array.isArray(v)) { for (const x of v) { const r = findRemote(x); if (r) return r; } return null; }
    if (!isObj(v)) return null;
    if (typeof v.$ref === 'string' && !v.$ref.startsWith('#')) return v.$ref;
    for (const x of Object.values(v)) { const r = findRemote(x); if (r) return r; }
    return null;
  };
  const remote = findRemote(schema);
  if (remote) throw new Error(`the schema refers to "${remote}", which is outside this file; only local $ref (starting with #) is read, and nothing is fetched`);
  if (schema.openapi || schema.swagger) throw new Error('this is an OpenAPI document, not the schema of one record. Paste the schema for the record you want (one entry under components.schemas)');
  const $schema = String(schema.$schema ?? '');
  const draft = /draft-07|draft-06|draft-04/.test($schema) ? '07' : '2020-12';
  // A schema for a list of records: map one record, validate each.
  let record: S = schema;
  if (readType(norm(schema, schema)).type === 'array' && isObj(schema.items)) {
    const { items, type: _t, ...rest } = schema;
    record = { ...rest, ...norm(schema, items as S) };
  }
  const fields: TargetField[] = [];
  const skipped: { id: string; reason: string }[] = [];
  flatten(schema, record, null, [], true, fields, 0, skipped);
  if (fields.length === 0) throw new Error('the schema has no properties to map');
  return { kind: 'schema', schema: record, draft, fields, skipped };
}

export interface Loosen { intAsNumber?: boolean; nullable?: boolean; optional?: boolean }

/** A schema inferred from one example record. Shown for confirmation, with one-click loosening. */
export function inferSchema(example: Json, loosen: Loosen = {}): Record<string, unknown> {
  const node = (v: Json): S => {
    const nul = (s: S): S => (loosen.nullable && s.type && s.type !== 'object' ? { ...s, type: [s.type as string, 'null'] } : s);
    if (v === null) return {};
    if (Array.isArray(v)) return { type: 'array', items: v.length ? node(v[0]) : {} };
    if (typeof v === 'object') {
      const props: S = {};
      for (const [k, x] of Object.entries(v)) props[k] = node(x);
      return { type: 'object', properties: props, ...(loosen.optional ? {} : { required: Object.keys(v).filter((k) => v[k] !== null) }) };
    }
    if (typeof v === 'number') return nul({ type: Number.isInteger(v) && !loosen.intAsNumber ? 'integer' : 'number' });
    if (typeof v === 'boolean') return nul({ type: 'boolean' });
    if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return nul({ type: 'string', format: 'date' });
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return nul({ type: 'string', format: 'date-time' });
    if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v)) return nul({ type: 'string', format: 'email' });
    if (/^https?:\/\//.test(v)) return nul({ type: 'string', format: 'uri' });
    return nul({ type: 'string' });
  };
  return { $schema: 'https://json-schema.org/draft/2020-12/schema', ...node(example) };
}

export function targetFromExample(text: string, loosen: Loosen = {}): Target {
  const { value } = parseJson(text.trim());
  const ex = Array.isArray(value) ? value[0] : value;
  if (!ex || typeof ex !== 'object' || Array.isArray(ex)) throw new Error('an example record is a JSON object');
  const schema = inferSchema(ex, loosen);
  const t = targetFromSchema(JSON.stringify(schema));
  return { ...t, kind: 'example' };
}

/** Column names, one per line or comma-separated. Dots nest (`customer.email`); `items[].sku` is a line item. */
export function targetFromColumns(text: string): Target {
  if (looksLikeTypeScript(text)) throw new Error('this looks like a TypeScript type. Choose "TypeScript type" above and it will be read as one');
  const names = text.split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
  if (names.length === 0) throw new Error('no column names');
  const fields: TargetField[] = [];
  const arrays = new Set<string>();
  for (const n of names) {
    const m = /^(.+?)\[\]\.(.+)$/.exec(n);
    if (m) {
      const ctx = m[1].split('.');
      if (!arrays.has(m[1])) { arrays.add(m[1]); fields.push({ id: `${m[1]}[]`, context: null, path: ctx, kind: 'object_array', nullable: true, required: false }); }
      fields.push({ id: n, context: ctx, path: m[2].split('.'), kind: 'scalar', nullable: true, required: false });
    } else if (n.endsWith('[]')) {
      fields.push({ id: n, context: null, path: n.slice(0, -2).split('.'), kind: 'scalar_array', nullable: true, required: false });
    } else fields.push({ id: n, context: null, path: n.split('.'), kind: 'scalar', nullable: true, required: false });
  }
  return { kind: 'columns', draft: null, fields };
}

/** True when the text reads as a TypeScript type or interface rather than JSON. */
export const looksLikeTypeScript = (text: string) => /^\s*(export\s+)?(interface\s+\w+|type\s+\w+\s*=)/m.test(text);

/**
 * A TypeScript interface or object type, as an integration developer already has it. Reads primitives,
 * `T[]` and `Array<T>`, optional `?`, `| null`, string-literal unions (as an enum), `Date` (as date-time) and
 * inline object types. Anything else becomes an untyped field rather than an error.
 */
export function targetFromTypeScript(text: string): Target {
  const src = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  const decls = new Map<string, string>();
  const re = /(?:export\s+)?(?:interface\s+(\w+)(?:\s+extends\s+[\w,\s]+)?\s*|type\s+(\w+)\s*=\s*)\{/g;
  let m: RegExpExecArray | null;
  const bodyAt = (i: number) => { let d = 0; for (let j = i; j < src.length; j++) { if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) return src.slice(i + 1, j); } throw new Error("the type's braces don't balance"); };
  while ((m = re.exec(src))) decls.set(m[1] ?? m[2], bodyAt(re.lastIndex - 1));
  if (decls.size === 0) throw new Error('no interface or object type found');
  const first = [...decls.keys()][0];
  const splitTop = (body: string, sep: RegExp) => { const out: string[] = []; let d = 0, cur = ''; for (const c of body) { if ('{<(['.includes(c)) d++; if ('}>)]'.includes(c)) d--; if (d === 0 && sep.test(c)) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += c; } if (cur.trim()) out.push(cur.trim()); return out; };
  const typeOf = (t: string, seen: string[]): S => {
    t = t.trim();
    const parts = splitTop(t, /\|/);
    if (parts.length > 1) {
      const nonNull = parts.filter((x) => x !== 'null' && x !== 'undefined');
      if (nonNull.every((x) => /^(['"]).*\1$/.test(x))) return { type: nonNull.length < parts.length ? ['string', 'null'] : 'string', enum: nonNull.map((x) => x.slice(1, -1)) };
      const inner = typeOf(nonNull.join(' | '), seen);
      return nonNull.length < parts.length && typeof inner.type === 'string' ? { ...inner, type: [inner.type, 'null'] } : inner;
    }
    if (t.endsWith('[]')) return { type: 'array', items: typeOf(t.slice(0, -2).replace(/^\((.*)\)$/, '$1'), seen) };
    const arr = /^(?:Readonly)?Array<(.+)>$/.exec(t);
    if (arr) return { type: 'array', items: typeOf(arr[1], seen) };
    if (t.startsWith('{')) return objectOf(t.slice(1, -1), seen);
    if (t === 'string') return { type: 'string' };
    if (t === 'number' || t === 'bigint') return { type: 'number' };
    if (t === 'boolean') return { type: 'boolean' };
    if (t === 'Date') return { type: 'string', format: 'date-time' };
    if (/^(['"]).*\1$/.test(t)) return { type: 'string', enum: [t.slice(1, -1)] };
    if (decls.has(t) && !seen.includes(t)) return objectOf(decls.get(t)!, [...seen, t]);
    return {};
  };
  const objectOf = (body: string, seen: string[]): S => {
    const props: S = {};
    const required: string[] = [];
    for (const member of splitTop(body, /[;,\n]/)) {
      const mm = /^(?:readonly\s+)?["']?([\w$-]+)["']?(\?)?\s*:\s*([\s\S]+)$/.exec(member);
      if (!mm) continue;
      props[mm[1]] = typeOf(mm[3], seen);
      if (!mm[2]) required.push(mm[1]);
    }
    return { type: 'object', properties: props, required };
  };
  const schema = { $schema: 'https://json-schema.org/draft/2020-12/schema', ...objectOf(decls.get(first)!, [first]) };
  return { ...targetFromSchema(JSON.stringify(schema)), kind: 'typescript' };
}
