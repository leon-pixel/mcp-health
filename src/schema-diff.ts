export type SchemaChangeKind = "breaking" | "non-breaking";

export type SchemaChange = {
  kind: SchemaChangeKind;
  code: string;
  message: string;
  param?: string;
};

type SchemaObject = Record<string, unknown>;

function asSchema(value: unknown): SchemaObject | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as SchemaObject;
}

function typeSet(schema: SchemaObject | undefined): Set<string> {
  if (!schema) return new Set();
  const type = schema.type;
  if (typeof type === "string") return new Set([type]);
  if (Array.isArray(type)) {
    return new Set(type.filter((item): item is string => typeof item === "string"));
  }
  return new Set();
}

function requiredSet(schema: SchemaObject | undefined): Set<string> {
  const required = schema?.required;
  if (!Array.isArray(required)) return new Set();
  return new Set(required.filter((item): item is string => typeof item === "string"));
}

function propertiesOf(schema: SchemaObject | undefined): Record<string, SchemaObject> {
  const properties = asSchema(schema?.properties);
  if (!properties) return {};
  const out: Record<string, SchemaObject> = {};
  for (const [name, value] of Object.entries(properties)) {
    const nested = asSchema(value);
    if (nested) out[name] = nested;
  }
  return out;
}

function typesCompatible(previous: Set<string>, next: Set<string>): boolean {
  if (previous.size === 0 || next.size === 0) return previous.size === next.size;
  for (const item of previous) {
    if (next.has(item)) continue;
    if (item === "integer" && next.has("number")) continue;
    return false;
  }
  return true;
}

function schemaFingerprint(schema: SchemaObject): string {
  const copy = { ...schema };
  delete copy.description;
  delete copy.title;
  return JSON.stringify(copy);
}

function compareNested(
  previous: SchemaObject,
  next: SchemaObject,
  path: string,
  changes: SchemaChange[],
): void {
  const prevTypes = typeSet(previous);
  const nextTypes = typeSet(next);
  if (!typesCompatible(prevTypes, nextTypes) || !typesCompatible(nextTypes, prevTypes)) {
    const widened =
      typesCompatible(prevTypes, nextTypes) && !typesCompatible(nextTypes, prevTypes);
    changes.push({
      kind: widened ? "non-breaking" : "breaking",
      code: widened ? "PARAM_TYPE_WIDENED" : "PARAM_TYPE_CHANGED",
      message: widened
        ? `Parameter ${path} type widened from ${[...prevTypes].join("|") || "any"} to ${[...nextTypes].join("|") || "any"}`
        : `Parameter ${path} type changed from ${[...prevTypes].join("|") || "any"} to ${[...nextTypes].join("|") || "any"}`,
      param: path,
    });
  }

  if (previous.additionalProperties === true && next.additionalProperties === false) {
    changes.push({
      kind: "breaking",
      code: "ADDITIONAL_PROPERTIES_CLOSED",
      message: `Parameter ${path} no longer allows additional properties`,
      param: path,
    });
  }

  compareObjectParams(previous, next, path, changes);
}

function compareObjectParams(
  previous: SchemaObject | undefined,
  next: SchemaObject | undefined,
  prefix: string,
  changes: SchemaChange[],
): void {
  const prevProps = propertiesOf(previous);
  const nextProps = propertiesOf(next);
  const prevRequired = requiredSet(previous);
  const nextRequired = requiredSet(next);

  const removed = Object.keys(prevProps).filter((name) => !(name in nextProps));
  const added = Object.keys(nextProps).filter((name) => !(name in prevProps));

  const renamedTo = new Map<string, string>();
  const renamedFrom = new Set<string>();
  for (const oldName of removed) {
    const oldSchema = prevProps[oldName];
    if (!oldSchema) continue;
    const match = added.find((newName) => {
      if (renamedFrom.has(newName)) return false;
      const newSchema = nextProps[newName];
      return Boolean(newSchema && schemaFingerprint(oldSchema) === schemaFingerprint(newSchema));
    });
    if (!match) continue;
    renamedTo.set(oldName, match);
    renamedFrom.add(match);
    const path = prefix ? `${prefix}.${oldName}` : oldName;
    changes.push({
      kind: "breaking",
      code: "PARAM_RENAMED",
      message: `Parameter ${path} was renamed to ${match}`,
      param: path,
    });
  }

  for (const name of removed) {
    if (renamedTo.has(name)) {
      continue;
    }
    const path = prefix ? `${prefix}.${name}` : name;
    changes.push({
      kind: "breaking",
      code: "PARAM_REMOVED",
      message: `Parameter ${path} was removed`,
      param: path,
    });
  }

  for (const name of added) {
    if (renamedFrom.has(name)) continue;
    const path = prefix ? `${prefix}.${name}` : name;
    if (nextRequired.has(name)) {
      changes.push({
        kind: "breaking",
        code: "PARAM_REQUIRED_ADDED",
        message: `Required parameter ${path} was added`,
        param: path,
      });
    } else {
      changes.push({
        kind: "non-breaking",
        code: "PARAM_OPTIONAL_ADDED",
        message: `Optional parameter ${path} was added`,
        param: path,
      });
    }
  }

  for (const name of Object.keys(prevProps)) {
    const nextSchema = nextProps[name];
    const prevSchema = prevProps[name];
    if (!prevSchema || !nextSchema) continue;
    const path = prefix ? `${prefix}.${name}` : name;
    if (!prevRequired.has(name) && nextRequired.has(name)) {
      changes.push({
        kind: "breaking",
        code: "PARAM_NOW_REQUIRED",
        message: `Parameter ${path} is now required`,
        param: path,
      });
    } else if (prevRequired.has(name) && !nextRequired.has(name)) {
      changes.push({
        kind: "non-breaking",
        code: "PARAM_NOW_OPTIONAL",
        message: `Parameter ${path} is now optional`,
        param: path,
      });
    }
    compareNested(prevSchema, nextSchema, path, changes);
  }
}

/**
 * Compare two tool input schemas.
 * Removed or renamed parameters, newly required parameters, and incompatible
 * type changes are breaking. New optional parameters are not.
 */
export function diffInputSchema(previous: unknown, next: unknown): SchemaChange[] {
  const changes: SchemaChange[] = [];
  const prev = asSchema(previous) ?? {};
  const nxt = asSchema(next) ?? {};
  if (previous === undefined && next === undefined) return changes;
  if (previous === undefined && next !== undefined) {
    const required = requiredSet(nxt);
    if (required.size > 0) {
      changes.push({
        kind: "breaking",
        code: "PARAM_REQUIRED_ADDED",
        message: `Required parameters were added: ${[...required].sort().join(", ")}`,
      });
    } else if (Object.keys(propertiesOf(nxt)).length > 0) {
      changes.push({
        kind: "non-breaking",
        code: "PARAM_OPTIONAL_ADDED",
        message: "Optional input schema parameters were added",
      });
    }
    return changes;
  }
  compareObjectParams(prev, nxt, "", changes);
  return changes;
}
