import { descriptionsDiffer, inspectDescription } from "./description-drift.js";
import { classifyProbeFailure, worstFailureClass } from "./failure.js";
import {
  DEFAULT_LOCKFILE,
  normalizeServerCatalog,
  readLockfile,
  resolveLockfilePath,
  serverKey,
} from "./catalog.js";
import { loadConfiguredServers, type LoadOptions } from "./load.js";
import { probeServer } from "./probe.js";
import { diffInputSchema } from "./schema-diff.js";
import type {
  CatalogLockfile,
  CatalogPrompt,
  CatalogResource,
  CatalogServer,
  DiffReport,
  DriftChange,
  Severity,
} from "./types.js";

export type DiffOptions = LoadOptions & {
  lockfile?: string;
  probeTimeoutMs?: number;
};

function change(
  severity: Severity,
  code: string,
  message: string,
  extra: Partial<DriftChange> = {},
): DriftChange {
  return { severity, code, message, ...extra };
}

function describeTarget(kind: string, name: string, server: string): string {
  return `${kind} ${name} on ${server}`;
}

function compareDescriptions(
  kind: "tool" | "resource" | "prompt",
  server: CatalogServer,
  name: string,
  previous: string | undefined,
  next: string | undefined,
  changes: DriftChange[],
): void {
  if (!descriptionsDiffer(previous, next)) {
    const live = inspectDescription(next);
    if (live.suspicious && previous === undefined) {
      changes.push(
        change(
          "fail",
          "DESCRIPTION_SUSPICIOUS",
          `${describeTarget(kind, name, server.name)} description contains ${live.reasons.join(", ")}`,
          { server: server.name, file: server.file, kind, name, breaking: true },
        ),
      );
    }
    return;
  }
  const live = inspectDescription(next);
  if (live.suspicious) {
    changes.push(
      change(
        "fail",
        "DESCRIPTION_SUSPICIOUS",
        `${describeTarget(kind, name, server.name)} description drifted and contains ${live.reasons.join(", ")}`,
        { server: server.name, file: server.file, kind, name, breaking: true },
      ),
    );
    return;
  }
  changes.push(
    change(
      "warn",
      "DESCRIPTION_CHANGED",
      `${describeTarget(kind, name, server.name)} description changed`,
      { server: server.name, file: server.file, kind, name, breaking: false },
    ),
  );
}

function compareTools(previous: CatalogServer, live: CatalogServer, changes: DriftChange[]): void {
  const prev = new Map(previous.tools.map((tool) => [tool.name, tool]));
  const next = new Map(live.tools.map((tool) => [tool.name, tool]));

  for (const tool of live.tools) {
    if (prev.has(tool.name)) continue;
    changes.push(
      change("warn", "TOOL_ADDED", `Tool ${tool.name} was added on ${live.name}`, {
        server: live.name,
        file: live.file,
        kind: "tool",
        name: tool.name,
        breaking: false,
      }),
    );
    compareDescriptions("tool", live, tool.name, undefined, tool.description, changes);
  }

  for (const tool of previous.tools) {
    if (next.has(tool.name)) continue;
    changes.push(
      change("fail", "TOOL_REMOVED", `Tool ${tool.name} was removed from ${live.name}`, {
        server: live.name,
        file: live.file,
        kind: "tool",
        name: tool.name,
        breaking: true,
      }),
    );
  }

  for (const tool of live.tools) {
    const before = prev.get(tool.name);
    if (!before) continue;
    compareDescriptions("tool", live, tool.name, before.description, tool.description, changes);
    const schemaChanges = diffInputSchema(before.inputSchema, tool.inputSchema);
    for (const schemaChange of schemaChanges) {
      const breaking = schemaChange.kind === "breaking";
      changes.push(
        change(
          breaking ? "fail" : "warn",
          breaking ? "SCHEMA_BREAKING" : "SCHEMA_NON_BREAKING",
          `Tool ${tool.name} on ${live.name}: ${schemaChange.message}`,
          {
            server: live.name,
            file: live.file,
            kind: "tool",
            name: tool.name,
            breaking,
          },
        ),
      );
    }
  }
}

function resourceChanged(previous: CatalogResource, next: CatalogResource): boolean {
  return (
    (previous.name ?? "") !== (next.name ?? "") ||
    (previous.mimeType ?? "") !== (next.mimeType ?? "")
  );
}

function compareResources(
  previous: CatalogServer,
  live: CatalogServer,
  changes: DriftChange[],
): void {
  const prev = new Map(previous.resources.map((item) => [item.uri, item]));
  const next = new Map(live.resources.map((item) => [item.uri, item]));

  for (const resource of live.resources) {
    if (prev.has(resource.uri)) continue;
    changes.push(
      change(
        "warn",
        "RESOURCE_ADDED",
        `Resource ${resource.uri} was added on ${live.name}`,
        {
          server: live.name,
          file: live.file,
          kind: "resource",
          name: resource.uri,
          breaking: false,
        },
      ),
    );
    compareDescriptions(
      "resource",
      live,
      resource.uri,
      undefined,
      resource.description,
      changes,
    );
  }

  for (const resource of previous.resources) {
    if (next.has(resource.uri)) continue;
    changes.push(
      change(
        "fail",
        "RESOURCE_REMOVED",
        `Resource ${resource.uri} was removed from ${live.name}`,
        {
          server: live.name,
          file: live.file,
          kind: "resource",
          name: resource.uri,
          breaking: true,
        },
      ),
    );
  }

  for (const resource of live.resources) {
    const before = prev.get(resource.uri);
    if (!before) continue;
    compareDescriptions(
      "resource",
      live,
      resource.uri,
      before.description,
      resource.description,
      changes,
    );
    if (resourceChanged(before, resource)) {
      changes.push(
        change(
          "warn",
          "RESOURCE_CHANGED",
          `Resource ${resource.uri} metadata changed on ${live.name}`,
          {
            server: live.name,
            file: live.file,
            kind: "resource",
            name: resource.uri,
            breaking: false,
          },
        ),
      );
    }
  }
}

function promptArgsKey(prompt: CatalogPrompt): string {
  return JSON.stringify(prompt.arguments ?? []);
}

function comparePrompts(previous: CatalogServer, live: CatalogServer, changes: DriftChange[]): void {
  const prev = new Map(previous.prompts.map((item) => [item.name, item]));
  const next = new Map(live.prompts.map((item) => [item.name, item]));

  for (const prompt of live.prompts) {
    if (prev.has(prompt.name)) continue;
    changes.push(
      change("warn", "PROMPT_ADDED", `Prompt ${prompt.name} was added on ${live.name}`, {
        server: live.name,
        file: live.file,
        kind: "prompt",
        name: prompt.name,
        breaking: false,
      }),
    );
    compareDescriptions("prompt", live, prompt.name, undefined, prompt.description, changes);
  }

  for (const prompt of previous.prompts) {
    if (next.has(prompt.name)) continue;
    changes.push(
      change("fail", "PROMPT_REMOVED", `Prompt ${prompt.name} was removed from ${live.name}`, {
        server: live.name,
        file: live.file,
        kind: "prompt",
        name: prompt.name,
        breaking: true,
      }),
    );
  }

  for (const prompt of live.prompts) {
    const before = prev.get(prompt.name);
    if (!before) continue;
    compareDescriptions("prompt", live, prompt.name, before.description, prompt.description, changes);
    const prevRequired = new Set(
      (before.arguments ?? []).filter((item) => item.required).map((item) => item.name),
    );
    const nextRequired = new Set(
      (prompt.arguments ?? []).filter((item) => item.required).map((item) => item.name),
    );
    const prevNames = new Set((before.arguments ?? []).map((item) => item.name));
    const nextNames = new Set((prompt.arguments ?? []).map((item) => item.name));
    for (const name of prevNames) {
      if (nextNames.has(name)) continue;
      changes.push(
        change(
          "fail",
          "PROMPT_ARG_REMOVED",
          `Prompt ${prompt.name} on ${live.name} removed argument ${name}`,
          {
            server: live.name,
            file: live.file,
            kind: "prompt",
            name: prompt.name,
            breaking: true,
          },
        ),
      );
    }
    for (const name of nextNames) {
      if (prevNames.has(name)) {
        if (!prevRequired.has(name) && nextRequired.has(name)) {
          changes.push(
            change(
              "fail",
              "PROMPT_ARG_REQUIRED",
              `Prompt ${prompt.name} on ${live.name} argument ${name} is now required`,
              {
                server: live.name,
                file: live.file,
                kind: "prompt",
                name: prompt.name,
                breaking: true,
              },
            ),
          );
        }
        continue;
      }
      const added = (prompt.arguments ?? []).find((item) => item.name === name);
      const breaking = Boolean(added?.required);
      changes.push(
        change(
          breaking ? "fail" : "warn",
          breaking ? "PROMPT_ARG_REQUIRED_ADDED" : "PROMPT_ARG_OPTIONAL_ADDED",
          `Prompt ${prompt.name} on ${live.name} added ${breaking ? "required" : "optional"} argument ${name}`,
          {
            server: live.name,
            file: live.file,
            kind: "prompt",
            name: prompt.name,
            breaking,
          },
        ),
      );
    }
    if (
      promptArgsKey(before) !== promptArgsKey(prompt) &&
      !changes.some(
        (item) =>
          item.server === live.name &&
          item.name === prompt.name &&
          (item.code.startsWith("PROMPT_ARG_") || item.code === "PROMPT_REMOVED"),
      )
    ) {
      changes.push(
        change(
          "warn",
          "PROMPT_CHANGED",
          `Prompt ${prompt.name} arguments changed on ${live.name}`,
          {
            server: live.name,
            file: live.file,
            kind: "prompt",
            name: prompt.name,
            breaking: false,
          },
        ),
      );
    }
  }
}

export function diffCatalogs(previous: CatalogLockfile, live: CatalogLockfile): DriftChange[] {
  const changes: DriftChange[] = [];
  const prev = new Map(previous.servers.map((server) => [serverKey(server), server]));
  const next = new Map(live.servers.map((server) => [serverKey(server), server]));

  for (const server of live.servers) {
    if (prev.has(serverKey(server))) continue;
    changes.push(
      change("warn", "SERVER_ADDED", `Server ${server.name} was added (${server.file})`, {
        server: server.name,
        file: server.file,
        kind: "server",
        name: server.name,
        breaking: false,
      }),
    );
  }
  for (const server of previous.servers) {
    if (next.has(serverKey(server))) continue;
    changes.push(
      change("fail", "SERVER_REMOVED", `Server ${server.name} was removed (${server.file})`, {
        server: server.name,
        file: server.file,
        kind: "server",
        name: server.name,
        breaking: true,
      }),
    );
  }
  for (const server of live.servers) {
    const before = prev.get(serverKey(server));
    if (!before) continue;
    compareTools(before, server, changes);
    compareResources(before, server, changes);
    comparePrompts(before, server, changes);
  }
  return changes;
}

function summarize(changes: DriftChange[], servers: number): DiffReport["summary"] {
  const summary = {
    ok: 0,
    warn: 0,
    fail: 0,
    added: 0,
    removed: 0,
    changed: 0,
    breaking: 0,
    suspicious: 0,
    servers,
  };
  for (const item of changes) {
    if (item.severity === "fail") summary.fail += 1;
    else if (item.severity === "warn") summary.warn += 1;
    else summary.ok += 1;
    if (item.code.endsWith("_ADDED") || item.code === "SERVER_ADDED") summary.added += 1;
    if (item.code.endsWith("_REMOVED") || item.code === "SERVER_REMOVED") summary.removed += 1;
    if (item.code.includes("CHANGED") || item.code.startsWith("SCHEMA_")) summary.changed += 1;
    if (item.breaking) summary.breaking += 1;
    if (item.code === "DESCRIPTION_SUSPICIOUS") summary.suspicious += 1;
  }
  return summary;
}

export async function runDiff(options: DiffOptions): Promise<DiffReport> {
  const loaded = loadConfiguredServers(options);
  const lockfilePath = resolveLockfilePath(loaded.root, options.lockfile ?? DEFAULT_LOCKFILE);
  const changes: DriftChange[] = [];
  const probes: DiffReport["probes"] = [];
  const liveServers: CatalogServer[] = [];
  const timeoutMs = options.probeTimeoutMs ?? 8_000;

  for (const problem of loaded.problems) {
    changes.push(
      change(problem.severity === "ok" ? "warn" : problem.severity, problem.code, problem.message, {
        file: problem.file,
        kind: "server",
        breaking: problem.severity === "fail",
      }),
    );
  }

  let previous: CatalogLockfile;
  try {
    previous = readLockfile(lockfilePath);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = message.startsWith("Lockfile not found") ? "LOCKFILE_MISSING" : "LOCKFILE_INVALID";
    changes.push(
      change("fail", code, message, { file: lockfilePath, kind: "lockfile", breaking: true }),
    );
    return {
      scannedAt: new Date().toISOString(),
      root: loaded.root,
      lockfile: lockfilePath,
      changes,
      probes,
      summary: summarize(changes, 0),
    };
  }

  for (const item of loaded.servers) {
    if (item.skipReason) {
      changes.push(
        change(
          "warn",
          "PROBE_SKIPPED",
          `Skipped diff probe: ${item.skipReason}`,
          {
            server: item.server.name,
            file: item.relativeFile,
            kind: "server",
            name: item.server.name,
          },
        ),
      );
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
    if (probed.timing) {
      probes.push({
        name: item.server.name,
        file: item.relativeFile,
        timing: probed.timing,
        failureClass,
      });
    }
    const catalog = probed.catalog;
    if (probed.status === "fail" || !catalog?.toolsListed) {
      const detail =
        probed.findings.find((finding) => finding.severity === "fail")?.message ??
        "catalog probe failed";
      changes.push(
        change("fail", "CATALOG_PROBE_FAILED", `${item.server.name}: ${detail}`, {
          server: item.server.name,
          file: item.relativeFile,
          kind: "server",
          name: item.server.name,
          breaking: true,
        }),
      );
      continue;
    }
    for (const finding of probed.findings) {
      if (finding.severity !== "warn") continue;
      changes.push(
        change("warn", finding.code, finding.message, {
          server: item.server.name,
          file: item.relativeFile,
          kind: "server",
          name: item.server.name,
        }),
      );
    }
    liveServers.push(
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

  const live = { lockfileVersion: 1 as const, servers: liveServers };
  changes.push(...diffCatalogs(previous, live));

  return {
    scannedAt: new Date().toISOString(),
    root: loaded.root,
    lockfile: lockfilePath,
    changes,
    probes,
    summary: summarize(changes, liveServers.length),
  };
}

export function diffExitCode(report: DiffReport): number {
  if (report.changes.some((item) => item.severity === "fail") || report.summary.fail > 0) {
    return 2;
  }
  if (report.changes.some((item) => item.severity === "warn") || report.summary.warn > 0) {
    return 1;
  }
  return 0;
}

export function formatDiffHuman(report: DiffReport): string {
  const lines: string[] = [];
  lines.push(`mcp-health diff — ${report.root}`);
  lines.push(`lockfile ${report.lockfile}`);
  lines.push(
    `servers: ${report.summary.servers}  added: ${report.summary.added}  removed: ${report.summary.removed}  changed: ${report.summary.changed}  breaking: ${report.summary.breaking}  suspicious: ${report.summary.suspicious}  warn: ${report.summary.warn}  fail: ${report.summary.fail}`,
  );
  lines.push("");
  if (report.probes.length) {
    lines.push("Probe latency:");
    lines.push("  server  file  handshake  catalog  total  failure");
    for (const probe of report.probes) {
      lines.push(
        `  ${probe.name}  ${probe.file}  ${probe.timing.handshakeMs}ms  ${probe.timing.catalogMs}ms  ${probe.timing.totalMs}ms  ${probe.failureClass ?? "-"}`,
      );
    }
    lines.push("");
  }
  if (report.changes.length === 0) {
    lines.push("No catalog drift.");
  } else {
    for (const item of report.changes) {
      const breaking = item.breaking ? " breaking" : "";
      lines.push(`- ${item.severity.toUpperCase()} ${item.code}${breaking}: ${item.message}`);
    }
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

export function formatDiffJson(report: DiffReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
