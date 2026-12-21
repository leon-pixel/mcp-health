import { classifyProbeFailure, worstFailureClass } from "./failure.js";
import {
  DEFAULT_LOCKFILE,
  normalizeLockfile,
  normalizeServerCatalog,
  resolveLockfilePath,
  writeLockfile,
} from "./catalog.js";
import { loadConfiguredServers, type LoadOptions } from "./load.js";
import { probeServer } from "./probe.js";
import type {
  CatalogLockfile,
  CatalogServer,
  Finding,
  ProbeFailureClass,
  ProbeTiming,
  Severity,
} from "./types.js";

export type SnapshotOptions = LoadOptions & {
  output?: string;
  lockfile?: string;
  probeTimeoutMs?: number;
};

export type SnapshotProbe = {
  name: string;
  file: string;
  timing?: ProbeTiming;
  failureClass?: ProbeFailureClass;
};

export type SnapshotResult = {
  root: string;
  lockfilePath: string;
  lockfile: CatalogLockfile;
  findings: Finding[];
  probes: SnapshotProbe[];
  status: Severity;
};

function worst(a: Severity, b: Severity): Severity {
  const rank: Record<Severity, number> = { ok: 0, warn: 1, fail: 2 };
  return rank[a] >= rank[b] ? a : b;
}

export function snapshotLockfilePath(root: string, options: SnapshotOptions): string {
  if (options.output && options.lockfile && options.output !== options.lockfile) {
    throw new Error("--output and --lockfile must name the same path");
  }
  return resolveLockfilePath(root, options.output ?? options.lockfile ?? DEFAULT_LOCKFILE);
}

/** Probe configured servers and write a deterministic catalog lockfile. */
export async function runSnapshot(options: SnapshotOptions): Promise<SnapshotResult> {
  const loaded = loadConfiguredServers(options);
  const lockfilePath = snapshotLockfilePath(loaded.root, options);
  const findings: Finding[] = [...loaded.problems];
  const probes: SnapshotProbe[] = [];
  const catalogs: CatalogServer[] = [];
  const timeoutMs = options.probeTimeoutMs ?? 8_000;
  let status: Severity = findings.some((item) => item.severity === "fail") ? "fail" : "ok";

  if (loaded.servers.length === 0 && findings.length === 0) {
    findings.push({
      severity: "fail",
      code: "NO_CONFIG",
      message: "No MCP servers found to snapshot",
      file: loaded.root,
    });
    status = "fail";
  }

  for (const item of loaded.servers) {
    if (item.skipReason) {
      findings.push({
        severity: "warn",
        code: "PROBE_SKIPPED",
        message: `Skipped snapshot probe: ${item.skipReason}`,
        server: item.server.name,
        file: item.file,
        failureClass: "skipped",
      });
      status = worst(status, "warn");
      continue;
    }

    const probed = await probeServer(item.server, {
      timeoutMs,
      file: item.file,
      cwd: item.cwd,
      listTools: true,
      includeCatalog: true,
      platform: options.platform,
      home: options.home,
      env: options.env,
    });

    const failureClass =
      probed.failureClass ??
      worstFailureClass(probed.findings.map((finding) => finding.failureClass));
    probes.push({
      name: item.server.name,
      file: item.relativeFile,
      timing: probed.timing,
      failureClass,
    });

    for (const finding of probed.findings) {
      if (finding.severity === "ok") continue;
      findings.push({
        ...finding,
        failureClass: finding.failureClass ?? classifyProbeFailure(finding.code, finding.message),
      });
      status = worst(status, finding.severity);
    }

    const catalog = probed.catalog;
    if (probed.status === "fail" || !catalog?.toolsListed) {
      findings.push({
        severity: "fail",
        code: "SNAPSHOT_FAILED",
        message: `Could not snapshot catalog for ${item.server.name}`,
        server: item.server.name,
        file: item.file,
        failureClass: failureClass ?? "invalid_schema",
      });
      status = "fail";
      continue;
    }

    catalogs.push(
      normalizeServerCatalog({
        name: item.server.name,
        file: item.relativeFile,
        transport: item.server.transport.kind,
        tools: catalog.tools,
        resources: catalog.resourcesListed ? catalog.resources : [],
        prompts: catalog.promptsListed ? catalog.prompts : [],
      }),
    );
  }

  const lockfile = normalizeLockfile(catalogs);
  if (status !== "fail") {
    writeLockfile(lockfilePath, lockfile);
  }

  return {
    root: loaded.root,
    lockfilePath,
    lockfile,
    findings,
    probes,
    status,
  };
}

export function snapshotExitCode(result: SnapshotResult): number {
  if (result.status === "fail" || result.findings.some((item) => item.severity === "fail")) {
    return 2;
  }
  if (result.status === "warn" || result.findings.some((item) => item.severity === "warn")) {
    return 1;
  }
  return 0;
}

export function formatSnapshotHuman(result: SnapshotResult): string {
  const lines: string[] = [];
  lines.push(`mcp-health snapshot — ${result.root}`);
  if (result.status !== "fail") {
    lines.push(`wrote ${result.lockfilePath}`);
  } else {
    lines.push(`did not write ${result.lockfilePath}`);
  }
  lines.push(
    `servers: ${result.lockfile.servers.length}  findings: ${result.findings.length}`,
  );
  lines.push("");
  for (const probe of result.probes) {
    const timing = probe.timing
      ? `handshake ${probe.timing.handshakeMs}ms  catalog ${probe.timing.catalogMs}ms  total ${probe.timing.totalMs}ms`
      : "no timing";
    const failure = probe.failureClass ? `  failure ${probe.failureClass}` : "";
    lines.push(`[PROBE] ${probe.name}  ${probe.file}  ${timing}${failure}`);
  }
  if (result.probes.length) lines.push("");
  for (const finding of result.findings) {
    const klass = finding.failureClass ? ` [${finding.failureClass}]` : "";
    lines.push(
      `- ${finding.severity.toUpperCase()} ${finding.code}${klass}: ${finding.message}`,
    );
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function formatSnapshotJson(result: SnapshotResult): string {
  return `${JSON.stringify(
    {
      root: result.root,
      lockfilePath: result.lockfilePath,
      wrote: result.status !== "fail",
      status: result.status,
      lockfile: result.lockfile,
      probes: result.probes,
      findings: result.findings,
    },
    null,
    2,
  )}\n`;
}
