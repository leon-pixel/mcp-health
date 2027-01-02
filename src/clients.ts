/**
 * Client names `check --client` accepts, and the project files each client loads.
 *
 * `init` currently prints a smaller starter set. Names that discovery already
 * scans, including Gemini CLI, Copilot, Windsurf, and Qwen Code, are listed
 * here so `--client` can select them. Adding a later `init` starter is a
 * matter of teaching `init` the same canonical name and aliases.
 */

export type ScanClient =
  | "cursor"
  | "vscode"
  | "copilot"
  | "claude"
  | "claude-desktop"
  | "gemini"
  | "qwen"
  | "trae"
  | "antigravity"
  | "kiro"
  | "opencode"
  | "amazonq"
  | "amp"
  | "continue"
  | "junie"
  | "cline"
  | "roo"
  | "windsurf"
  | "devin"
  | "zed"
  | "codex"
  | "goose";

export type ScanClientSpec = {
  id: ScanClient;
  /** Canonical name first, then aliases. */
  names: readonly string[];
  /** Project-relative files this client loads. Empty when the client is user-only. */
  project: readonly string[];
  /** Continue also loads `.continue/mcpServers/*.{yaml,yml,json}`. */
  continueBlocks?: boolean;
};

/**
 * One row per client the scanner already knows.
 * Project paths match `PROJECT_CANDIDATES` plus Continue's block directory.
 */
export const SCAN_CLIENTS: readonly ScanClientSpec[] = [
  { id: "cursor", names: ["cursor"], project: [".cursor/mcp.json", "mcp.json"] },
  { id: "vscode", names: ["vscode", "vs-code"], project: [".vscode/mcp.json"] },
  { id: "copilot", names: ["copilot"], project: [".github/mcp.json"] },
  {
    id: "claude",
    names: ["claude", "claude-code"],
    project: [".mcp.json", ".claude/settings.json", ".claude/settings.local.json"],
  },
  { id: "claude-desktop", names: ["claude-desktop"], project: [] },
  { id: "gemini", names: ["gemini", "gemini-cli"], project: [".gemini/settings.json"] },
  { id: "qwen", names: ["qwen", "qwen-code"], project: [".qwen/settings.json"] },
  { id: "trae", names: ["trae"], project: [".trae/mcp.json"] },
  { id: "antigravity", names: ["antigravity"], project: [".agents/mcp_config.json"] },
  { id: "kiro", names: ["kiro"], project: [".kiro/settings/mcp.json"] },
  { id: "opencode", names: ["opencode"], project: ["opencode.json", "opencode.jsonc"] },
  {
    id: "amazonq",
    names: ["amazonq", "amazon-q"],
    project: [".amazonq/mcp.json", ".amazonq/default.json"],
  },
  { id: "amp", names: ["amp"], project: [".amp/settings.json", ".amp/settings.jsonc"] },
  {
    id: "continue",
    names: ["continue"],
    project: [".continue/config.yaml"],
    continueBlocks: true,
  },
  { id: "junie", names: ["junie"], project: [".junie/mcp/mcp.json"] },
  { id: "cline", names: ["cline"], project: [] },
  { id: "roo", names: ["roo", "roo-code"], project: [".roo/mcp.json"] },
  { id: "windsurf", names: ["windsurf"], project: [".windsurf/mcp_config.json"] },
  {
    id: "devin",
    names: ["devin"],
    project: [
      ".devin/mcp_config.json",
      ".devin/mcp_config.local.json",
      ".devin/config.json",
      ".devin/config.local.json",
    ],
  },
  { id: "zed", names: ["zed"], project: [".zed/settings.json"] },
  { id: "codex", names: ["codex"], project: [".codex/config.toml"] },
  { id: "goose", names: ["goose"], project: [] },
];

const CLIENT_BY_NAME = new Map<string, ScanClient>();
for (const spec of SCAN_CLIENTS) {
  for (const name of spec.names) CLIENT_BY_NAME.set(name, spec.id);
}

const SPEC_BY_ID = new Map<ScanClient, ScanClientSpec>(
  SCAN_CLIENTS.map((spec) => [spec.id, spec]),
);

/** Canonical names, in catalog order, for help and unknown-client errors. */
export function scanClientNameList(): string {
  const names = SCAN_CLIENTS.map((spec) => spec.id);
  if (names.length === 0) return "";
  if (names.length === 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")}, or ${names[names.length - 1]}`;
}

export function parseScanClient(value: string): ScanClient | undefined {
  return CLIENT_BY_NAME.get(value.trim().toLowerCase());
}

export function scanClientSpec(client: ScanClient): ScanClientSpec {
  const spec = SPEC_BY_ID.get(client);
  if (!spec) {
    throw new Error(`Unknown scan client: ${client}`);
  }
  return spec;
}

export function projectCandidatesFor(client: ScanClient): readonly string[] {
  return scanClientSpec(client).project;
}

export function clientCollectsContinueBlocks(client: ScanClient): boolean {
  return scanClientSpec(client).continueBlocks === true;
}

export function unknownScanClientMessage(value: string): string {
  return `Unknown client "${value}". Expected ${scanClientNameList()}.`;
}
