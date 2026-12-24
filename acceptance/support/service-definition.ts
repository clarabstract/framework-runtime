// What a service author writes besides the types and handlers a scenario is about, filled in from them so a
// scenario's schema can stay short: each value type's `@spec`, an entity spec for each entity, and a query
// that returns each entity in full where no operation does.
import { getNamedType, isObjectType, isUnionType, parse, visit, buildSchema, type GraphQLObjectType, type GraphQLOutputType, type GraphQLSchema, type ObjectTypeDefinitionNode, type TypeNode } from 'graphql';
import fs from 'node:fs';
import path from 'node:path';

export const FRAMEWORK_SCHEMA = path.resolve(import.meta.dirname, 'schema', 'framework.graphql');
const FRAMEWORK_TEXT = fs.readFileSync(FRAMEWORK_SCHEMA, 'utf8');

const kebab = (name: string): string => name.replace(/_/g, '-').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

const namedOf = (t: TypeNode): string => (t.kind === 'NamedType' ? t.name.value : namedOf(t.type));
const isList = (t: TypeNode): boolean => t.kind === 'ListType' || (t.kind === 'NonNullType' && isList(t.type));

/** An object type's `@spec(path:)`, if it has one. */
export function specPath(node: ObjectTypeDefinitionNode | null | undefined): string | undefined {
  for (const d of node?.directives ?? []) {
    if (d.name.value !== 'spec') continue;
    for (const a of d.arguments ?? []) if (a.name.value === 'path' && a.value.kind === 'StringValue') return a.value.value;
  }
  return undefined;
}

const entityOf = (node: ObjectTypeDefinitionNode | null | undefined): string | undefined => specPath(node)?.match(/^entities\.([^.]+)$/)?.[1];

/** The schema with `@spec(path: "value-types.<name>")` on every object type that has to say what it is and doesn't. */
export function withValueTypeSpecs(text: string): string {
  let document;
  try {
    document = parse(text);
  } catch {
    return text;
  }
  const returned = new Set<string>();
  for (const d of document.definitions) {
    if (d.kind === 'ObjectTypeDefinition' && /^(Query|Mutation)$/.test(d.name.value)) for (const f of d.fields ?? []) returned.add(namedOf(f.type));
  }
  const inserts: { at: number; text: string }[] = [];
  visit(document, {
    ObjectTypeDefinition(node) {
      const name = node.name.value;
      if (/^(Query|Mutation)$/.test(name) || specPath(node) !== undefined) return;
      if (node.interfaces?.some((i) => i.name.value === 'Error')) return;
      if (/(Page|Payload)$/.test(name) && returned.has(name)) return;
      const last = [node.name, ...(node.interfaces ?? []), ...(node.directives ?? [])].at(-1)!;
      inserts.push({ at: last.loc!.end, text: ` @spec(path: "value-types.${kebab(name)}")` });
    },
  });
  for (const i of inserts.sort((a, b) => b.at - a.at)) text = text.slice(0, i.at) + i.text + text.slice(i.at);
  return text;
}

/** The parts of `optional` that `text` uses, directly or through one another. Each part is one type definition. */
export function usedDefinitions(optional: string, text: string): string {
  const source = parse(optional);
  const parts = source.definitions.map((d) => ({ name: (d as { name: { value: string } }).name.value, text: optional.slice(d.loc!.start, d.loc!.end) }));
  const kept = new Set<string>();
  let looked = text;
  for (let grew = true; grew; ) {
    grew = false;
    for (const p of parts) {
      if (kept.has(p.name) || !new RegExp(`\\b${p.name}\\b`).test(looked)) continue;
      kept.add(p.name);
      looked += `\n${p.text}`;
      grew = true;
    }
  }
  return parts.filter((p) => kept.has(p.name)).map((p) => p.text).join('\n\n');
}

export function schemaFrom(text: string): GraphQLSchema {
  return buildSchema(`${FRAMEWORK_TEXT}\n${text}`, { assumeValidSDL: true });
}

/** A type for each entity no operation returns in full under any of its types: held only as links, or by nothing. */
export function entitiesNotReturned(text: string): string[] {
  let schema: GraphQLSchema;
  try {
    schema = schemaFrom(text);
  } catch {
    return [];
  }
  const inFull = new Set<string>();
  const seen = new Set<string>();
  const look = (type: GraphQLOutputType, insideEntity: boolean): void => {
    const named = getNamedType(type);
    if (isUnionType(named)) return named.getTypes().forEach((t) => look(t, insideEntity));
    if (!isObjectType(named)) return;
    const entity = entityOf(named.astNode) !== undefined;
    if (entity && insideEntity) return;
    if (entity) inFull.add(entityOf(named.astNode)!);
    const key = `${named.name} ${insideEntity}`;
    if (seen.has(key)) return;
    seen.add(key);
    for (const f of Object.values(named.getFields())) look(f.type, insideEntity || entity);
  };
  for (const root of [schema.getQueryType(), schema.getMutationType()]) {
    for (const f of Object.values(root?.getFields() ?? {})) look(f.type, false);
  }
  return Object.values(schema.getTypeMap())
    .filter((t): t is GraphQLObjectType => isObjectType(t) && entityOf(t.astNode) !== undefined && !inFull.has(entityOf(t.astNode)!))
    .map((t) => t.name);
}

const BUILT_IN: Record<string, string> = { String: 'short-text', Int: 'whole-number', Float: 'decimal', Decimal: 'decimal', Boolean: 'yes-no', Date: 'date', DateTime: 'date-time' };

/**
 * An entity spec for each entity type in the schema, by the entity's key. JSON, which is YAML too. The label is
 * the first required text property, or else the first property there is.
 */
export function entitySpecsFor(text: string): Record<string, Record<string, any>> {
  let document;
  try {
    document = parse(text);
  } catch {
    return {};
  }
  const entities = new Map<string, string>();
  const valueTypes = new Map<string, string>();
  const enums = new Map<string, string[]>();
  for (const d of document.definitions) {
    if (d.kind === 'EnumTypeDefinition') enums.set(d.name.value, (d.values ?? []).map((v) => kebab(v.name.value)));
    if (d.kind !== 'ObjectTypeDefinition') continue;
    const entity = entityOf(d);
    if (entity) entities.set(d.name.value, entity);
    else valueTypes.set(d.name.value, specPath(d) ?? `value-types.${kebab(d.name.value)}`);
  }
  const specs: Record<string, Record<string, any>> = {};
  for (const d of document.definitions) {
    if (d.kind !== 'ObjectTypeDefinition') continue;
    const entity = entityOf(d);
    if (!entity) continue;
    // An entity can have several types, each with some of its properties.
    const properties: Record<string, Record<string, unknown>> = specs[entity]?.properties ?? {};
    for (const f of d.fields ?? []) {
      if (f.name.value === 'id') continue;
      const type = namedOf(f.type);
      const values = enums.get(type);
      properties[kebab(f.name.value)] = {
        ...(values
          ? { type: 'one-of', values }
          : { type: entities.has(type) ? `entities.${entities.get(type)}` : (BUILT_IN[type] ?? valueTypes.get(type) ?? `scalars.${kebab(type === 'ID' ? f.name.value : type)}`) }),
        ...(isList(f.type) ? { many: true } : {}),
        ...(f.type.kind === 'NonNullType' ? { required: true } : {}),
      };
    }
    const names = Object.keys(properties);
    const label = names.find((n) => properties[n]!.type === 'short-text' && properties[n]!.required && !properties[n]!.many) ?? names[0];
    specs[entity] = {
      entity,
      description: `A ${entity} of the test service.`,
      identity: { 'same-when': 'They are the same record.', 'referred-to-as': 'By its label.' },
      ...(label ? { label: `{properties.${label}}` } : {}),
      properties,
    };
  }
  return specs;
}
