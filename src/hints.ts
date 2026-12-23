import { splitPackageSpec } from "./npm.js";

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** One line, so a hint cannot break the human report or an annotation. */
function oneLine(value: string): string {
  return value.replace(/[\u0000-\u001F\u007F]+/g, " ").trim();
}

/**
 * `${env:NAME}` is safe to paste. A key that is not an env name gets no
 * sample value, so the hint cannot hand back a placeholder or a secret.
 */
function envSnippet(field: "env" | "headers" | "auth", key: string): string {
  const name = oneLine(key);
  if (!IDENTIFIER.test(name)) {
    return `Replace ${field} ${JSON.stringify(name)} with a real value.`;
  }
  const snippet = `${JSON.stringify(name)}: ${JSON.stringify("${env:" + name + "}")}`;
  return `Replace ${field} ${JSON.stringify(name)} with a real value, or paste ${snippet}.`;
}

export function commandNotFoundHint(command: string): string {
  const shown = oneLine(command);
  return `Install ${JSON.stringify(shown)} so it is on PATH, or change "command" to a program that is already installed.`;
}

/** The argument to paste in place of an unpinned spec. Floating tags are dropped. */
export function unpinnedPackageHint(pkg: string): string {
  const { name, version } = splitPackageSpec(pkg);
  const pinned = version ? `${name}@<version>` : `${oneLine(pkg)}@<version>`;
  return `Change the package argument to ${JSON.stringify(oneLine(pinned))}.`;
}

export function badUrlHint(field: string): string {
  return `Set ${JSON.stringify(field)} to an absolute URL such as "https://example.com/mcp".`;
}

export function badUrlProtocolHint(field: string, protocol: string): string {
  const shown = /^[a-z0-9.+-]+:$/i.test(protocol) ? protocol : "unsupported";
  return `Replace the ${shown} value of ${JSON.stringify(field)} with a supported URL such as "https://example.com/mcp".`;
}

export function placeholderEnvHint(key: string): string {
  return envSnippet("env", key);
}

export function placeholderHeaderHint(
  field: "headers" | "auth",
  key: string,
): string {
  return envSnippet(field, key);
}

export function envFileMissingHint(filePath: string): string {
  return `Create ${JSON.stringify(oneLine(filePath))}, or set "envFile" to a file that exists.`;
}

export function noTransportHint(): string {
  return 'Add a stdio "command" (for example "command": "npx", "args": ["-y", "package@<version>"]) or a remote "url" (for example "url": "https://example.com/mcp").';
}

export function missingTransportTypeHint(): string {
  return 'Paste "type": "http" next to "url" ("sse", "ws", and "streamable-http" also work).';
}

export function scriptNotFoundHint(script: string): string {
  return `Create ${JSON.stringify(oneLine(script))}, or change the script argument to a file that exists.`;
}

/** `npx`, `npx.cmd`, and a path to `npm` share the launcher the finding already named. */
export function npxNoPackageHint(command: string): string {
  const base = (command.split(/[/\\]/).pop() ?? command).replace(/\.(cmd|exe)$/i, "");
  if (base.toLowerCase() === "npm") {
    return 'Add a package argument such as "package@<version>" after "exec".';
  }
  return 'Add a package argument such as "package@<version>" to the "npx" args.';
}

/**
 * Names `args[n]` only. The argument text can be a placeholder or a secret,
 * so it is not copied into the hint.
 */
export function placeholderArgHint(indexes: readonly number[]): string {
  const names = indexes.map((index) => `args[${index}]`);
  if (names.length === 0) {
    return "Replace the placeholder argument with a real value.";
  }
  if (names.length === 1) {
    return `Replace ${names[0]} with a real value.`;
  }
  if (names.length === 2) {
    return `Replace ${names[0]} and ${names[1]} with real values.`;
  }
  return `Replace ${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]} with real values.`;
}

/**
 * `hits` are the same `token in field` labels as the finding message.
 * Those labels name variables, not resolved values.
 */
export function unresolvedVariableHint(hits: readonly string[]): string {
  const shown = hits.map(oneLine).filter(Boolean);
  if (shown.length === 0) {
    return "Replace the unresolved variable with a literal value, or set the referenced environment variable.";
  }
  if (shown.length === 1) {
    return `Resolve ${shown[0]}, or replace that variable with a literal value.`;
  }
  return `Resolve ${shown.join("; ")}, or replace those variables with literal values.`;
}

export function authEnvUnsetHint(envName: string): string {
  const name = oneLine(envName);
  return `Set ${JSON.stringify(name)} in the environment, or change the auth env name to a variable that is set.`;
}

/** Project settings move to `.mcp.json`. User settings move to `~/.claude.json`. */
export function mcpServersIgnoredHint(destination: ".mcp.json" | "~/.claude.json"): string {
  return `Move mcpServers to ${JSON.stringify(destination)}.`;
}

const SCHEMA_ROOTS = new Set([
  "mcpServers",
  "amp.mcpServers",
  "servers",
  "context_servers",
  "mcp_servers",
  "mcp",
  "extensions",
]);

/**
 * First schema path in a SCHEMA_ERROR message.
 * The rest of the message can include a received type; values stay out.
 */
export function schemaPathFromError(message: string): string | undefined {
  const first = oneLine(message).split("; ")[0] ?? "";
  const colon = first.indexOf(": ");
  const head = colon > 0 ? first.slice(0, colon) : first;
  const dotted = head.match(/^((?:amp\.)?[A-Za-z_][\w.-]*(?:\.[\w.-]+)*)/);
  const candidate = dotted?.[1];
  if (!candidate) return undefined;
  if (candidate.includes(".") || SCHEMA_ROOTS.has(candidate)) return candidate;
  return undefined;
}

/** Names the schema path when the message has one. Does not copy received values. */
export function schemaErrorHint(filePath: string, message: string): string {
  const file = JSON.stringify(oneLine(filePath));
  const path = schemaPathFromError(message);
  if (path) {
    return `Change ${path} in ${file} so it matches the expected type.`;
  }
  return `Fix the schema error in ${file}.`;
}

/**
 * Names the file only. Parser detail can quote a snippet of the config,
 * so it is not copied into the hint.
 */
export function parseErrorHint(filePath: string, message = ""): string {
  const file = JSON.stringify(oneLine(filePath));
  const text = oneLine(message);
  if (text.startsWith("Invalid TOML")) return `Fix the TOML syntax in ${file}.`;
  if (text.startsWith("Invalid YAML")) return `Fix the YAML syntax in ${file}.`;
  return `Fix the JSON syntax in ${file}.`;
}

/** Map key that holds servers in this config file. */
export function emptyServerMapName(filePath: string, format: string): string {
  const normalized = filePath.replace(/\\/g, "/");
  if (
    /(?:^|\/)\.amp\/settings\.jsonc?$/.test(normalized) ||
    /(?:^|\/)\.config\/amp\/settings\.jsonc?$/.test(normalized)
  ) {
    return "amp.mcpServers";
  }
  if (format === "servers") return "servers";
  if (format === "contextServers") return "context_servers";
  if (format === "codex") return "mcp_servers";
  if (format === "opencode") return "mcp";
  if (format === "goose") return "extensions";
  return "mcpServers";
}

export function emptyServersHint(filePath: string, mapName: string): string {
  return `Add a server to the empty ${oneLine(mapName)} map in ${JSON.stringify(oneLine(filePath))}.`;
}

export function emptyToolsHint(): string {
  return "Add a tool, or rerun --probe with --no-tools to skip the tools/list step.";
}

export function toolsListFailedHint(): string {
  return "Fix the server so the tools/list probe step succeeds, or rerun with --no-tools.";
}

export function probeFailedHint(): string {
  return "Fix the server so the initialize probe step succeeds, then rerun --probe.";
}

/** Hint for the probe warn/fail codes that name a probe step. Other codes stay unchanged. */
export function probeFindingHint(code: string): string | undefined {
  if (code === "EMPTY_TOOLS") return emptyToolsHint();
  if (code === "TOOLS_LIST_FAILED") return toolsListFailedHint();
  if (code === "PROBE_FAILED") return probeFailedHint();
  return undefined;
}
