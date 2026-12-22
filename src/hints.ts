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
