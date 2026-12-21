export type Severity = "ok" | "warn" | "fail";

export type ServerTransport =
  | { kind: "stdio"; command: string; args: string[] }
  | { kind: "http"; url: string }
  | { kind: "unknown" };

export type ParsedServer = {
  name: string;
  transport: ServerTransport;
  raw: Record<string, unknown>;
};

export type ConfigFile = {
  path: string;
  format:
    | "mcpServers"
    | "servers"
    | "contextServers"
    | "codex"
    | "opencode"
    | "goose"
    | "none"
    | "unknown"
    | "invalid";
  servers: ParsedServer[];
  /** Set when format is "invalid". */
  error?: string;
};

/**
 * Structured probe failure. Existing finding codes stay the same.
 * Omitted on ok findings and on static (non-probe) findings.
 */
export type ProbeFailureClass =
  | "timeout"
  | "transport_drop"
  | "auth"
  | "invalid_schema"
  | "crash"
  | "protocol_error"
  | "http_error"
  | "skipped";

export type ProbeTiming = {
  handshakeMs: number;
  catalogMs: number;
  totalMs: number;
};

export type Finding = {
  severity: Severity;
  code: string;
  message: string;
  /**
   * One remediation sentence. Set for common warn and fail codes.
   * Omitted when there is nothing to paste. Never includes a secret.
   */
  hint?: string;
  /**
   * Probe failure category. Set on probe warn/fail findings.
   * Existing codes such as `PROBE_FAILED` are unchanged.
   */
  failureClass?: ProbeFailureClass;
  server?: string;
  file?: string;
};

export type ConfigScope = "project" | "user";

export type ServerReport = {
  name: string;
  file: string;
  transport: ServerTransport["kind"];
  status: Severity;
  findings: Finding[];
  /**
   * `project` for a repository config, `user` for a user-level file.
   * Omitted on a scan-level row such as `NO_CONFIG`.
   */
  scope?: ConfigScope;
  /**
   * Present when `--probe` ran for this server.
   * Timing is milliseconds. `failureClass` is set when the probe did not succeed.
   */
  probe?: {
    timing: ProbeTiming;
    failureClass?: ProbeFailureClass;
  };
};

export type HealthReport = {
  scannedAt: string;
  root: string;
  files: string[];
  servers: ServerReport[];
  summary: {
    ok: number;
    warn: number;
    fail: number;
    files: number;
    servers: number;
    /** Settings files with no MCP section. Not included in ok/warn/fail. */
    skipped: number;
    /**
     * Warnings on a config file that are not server rows, such as EMPTY_SERVERS.
     * Not included in `warn`, so `ok + warn + fail` still equals `servers`.
     */
    configWarnings: number;
  };
};

export type CatalogTool = {
  name: string;
  description?: string;
  inputSchema?: unknown;
};

export type CatalogResource = {
  uri: string;
  name?: string;
  description?: string;
  mimeType?: string;
};

export type CatalogPromptArgument = {
  name: string;
  description?: string;
  required?: boolean;
};

export type CatalogPrompt = {
  name: string;
  description?: string;
  arguments?: CatalogPromptArgument[];
};

export type CatalogServer = {
  name: string;
  file: string;
  transport: ServerTransport["kind"];
  tools: CatalogTool[];
  resources: CatalogResource[];
  prompts: CatalogPrompt[];
};

/** Deterministic catalog lockfile. Never includes env, headers, or session ids. */
export type CatalogLockfile = {
  lockfileVersion: 1;
  servers: CatalogServer[];
};

export type DriftChange = {
  severity: Severity;
  code: string;
  message: string;
  server?: string;
  file?: string;
  kind?: "tool" | "resource" | "prompt" | "server" | "lockfile";
  name?: string;
  breaking?: boolean;
};

export type DiffReport = {
  scannedAt: string;
  root: string;
  lockfile: string;
  changes: DriftChange[];
  probes: Array<{
    name: string;
    file: string;
    timing: ProbeTiming;
    failureClass?: ProbeFailureClass;
  }>;
  summary: {
    ok: number;
    warn: number;
    fail: number;
    added: number;
    removed: number;
    changed: number;
    breaking: number;
    suspicious: number;
    servers: number;
  };
};
