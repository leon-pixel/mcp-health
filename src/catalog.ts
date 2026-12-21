import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { isAbsolute, relative, resolve } from "node:path";
import type {
  CatalogLockfile,
  CatalogPrompt,
  CatalogPromptArgument,
  CatalogResource,
  CatalogServer,
  CatalogTool,
  ServerTransport,
} from "./types.js";

export const DEFAULT_LOCKFILE = "mcp-health.lock.json";
export const LOCKFILE_VERSION = 1 as const;

/** Sort object keys so git diffs of the lockfile stay stable. */
export function stableNormalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stableNormalize);
  if (value && typeof value === "object") {
    const input = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(input).sort()) {
      out[key] = stableNormalize(input[key]);
    }
    return out;
  }
  return value;
}

export function stableStringify(value: unknown): string {
  return `${JSON.stringify(stableNormalize(value), null, 2)}\n`;
}

export function relativeCatalogFile(root: string, file: string): string {
  const rel = relative(root, file);
  if (rel && !rel.startsWith("..") && !isAbsolute(rel)) {
    return rel.replace(/\\/g, "/");
  }
  return file.replace(/\\/g, "/");
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  return value as Record<string, unknown>;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

export function normalizeTool(value: unknown): CatalogTool | undefined {
  const record = asRecord(value);
  if (!record || typeof record.name !== "string" || record.name.length === 0) {
    return undefined;
  }
  const tool: CatalogTool = { name: record.name };
  const description = optionalString(record.description);
  if (description !== undefined) tool.description = description;
  if (record.inputSchema !== undefined) {
    tool.inputSchema = stableNormalize(record.inputSchema);
  }
  return tool;
}

export function normalizeResource(value: unknown): CatalogResource | undefined {
  const record = asRecord(value);
  if (!record || typeof record.uri !== "string" || record.uri.length === 0) {
    return undefined;
  }
  const resource: CatalogResource = { uri: record.uri };
  const name = optionalString(record.name);
  const description = optionalString(record.description);
  const mimeType = optionalString(record.mimeType);
  if (name !== undefined) resource.name = name;
  if (description !== undefined) resource.description = description;
  if (mimeType !== undefined) resource.mimeType = mimeType;
  return resource;
}

function normalizeArgument(value: unknown): CatalogPromptArgument | undefined {
  const record = asRecord(value);
  if (!record || typeof record.name !== "string" || record.name.length === 0) {
    return undefined;
  }
  const argument: CatalogPromptArgument = { name: record.name };
  const description = optionalString(record.description);
  if (description !== undefined) argument.description = description;
  if (typeof record.required === "boolean") argument.required = record.required;
  return argument;
}

export function normalizePrompt(value: unknown): CatalogPrompt | undefined {
  const record = asRecord(value);
  if (!record || typeof record.name !== "string" || record.name.length === 0) {
    return undefined;
  }
  const prompt: CatalogPrompt = { name: record.name };
  const description = optionalString(record.description);
  if (description !== undefined) prompt.description = description;
  if (Array.isArray(record.arguments)) {
    prompt.arguments = record.arguments
      .map(normalizeArgument)
      .filter((item): item is CatalogPromptArgument => item !== undefined)
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  return prompt;
}

function byName<T extends { name: string }>(a: T, b: T): number {
  return a.name.localeCompare(b.name);
}

function byUri(a: CatalogResource, b: CatalogResource): number {
  const uri = a.uri.localeCompare(b.uri);
  if (uri !== 0) return uri;
  return (a.name ?? "").localeCompare(b.name ?? "");
}

export function normalizeServerCatalog(input: {
  name: string;
  file: string;
  transport: ServerTransport["kind"];
  tools: unknown[];
  resources: unknown[];
  prompts: unknown[];
}): CatalogServer {
  return {
    name: input.name,
    file: input.file,
    transport: input.transport,
    tools: input.tools
      .map(normalizeTool)
      .filter((item): item is CatalogTool => item !== undefined)
      .sort(byName),
    resources: input.resources
      .map(normalizeResource)
      .filter((item): item is CatalogResource => item !== undefined)
      .sort(byUri),
    prompts: input.prompts
      .map(normalizePrompt)
      .filter((item): item is CatalogPrompt => item !== undefined)
      .sort(byName),
  };
}

export function normalizeLockfile(servers: CatalogServer[]): CatalogLockfile {
  return {
    lockfileVersion: LOCKFILE_VERSION,
    servers: [...servers].sort((a, b) => {
      const file = a.file.localeCompare(b.file);
      if (file !== 0) return file;
      return a.name.localeCompare(b.name);
    }),
  };
}

export function lockfileContainsSecrets(text: string): boolean {
  return /Mcp-Session-Id|mcp-session-id|"headers"\s*:|"env"\s*:/i.test(text);
}

export function writeLockfile(path: string, lockfile: CatalogLockfile): void {
  const body = stableStringify(lockfile);
  if (lockfileContainsSecrets(body)) {
    throw new Error("Refusing to write a lockfile that contains secret fields");
  }
  writeFileSync(path, body);
}

export function readLockfile(path: string): CatalogLockfile {
  if (!existsSync(path)) {
    throw new Error(`Lockfile not found: ${path}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (err) {
    throw new Error(
      `Lockfile is not valid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const record = asRecord(parsed);
  if (!record || record.lockfileVersion !== LOCKFILE_VERSION || !Array.isArray(record.servers)) {
    throw new Error("Lockfile is missing lockfileVersion 1 or a servers array");
  }
  const servers: CatalogServer[] = [];
  for (const item of record.servers) {
    const server = asRecord(item);
    if (!server || typeof server.name !== "string" || typeof server.file !== "string") {
      throw new Error("Lockfile server is missing name or file");
    }
    const transport =
      server.transport === "stdio" || server.transport === "http" || server.transport === "unknown"
        ? server.transport
        : "unknown";
    servers.push(
      normalizeServerCatalog({
        name: server.name,
        file: server.file,
        transport,
        tools: Array.isArray(server.tools) ? server.tools : [],
        resources: Array.isArray(server.resources) ? server.resources : [],
        prompts: Array.isArray(server.prompts) ? server.prompts : [],
      }),
    );
  }
  return normalizeLockfile(servers);
}

export function resolveLockfilePath(root: string, lockfile?: string): string {
  return resolve(root, lockfile && lockfile.length > 0 ? lockfile : DEFAULT_LOCKFILE);
}

export function serverKey(server: { name: string; file: string }): string {
  return `${server.file}\0${server.name}`;
}
