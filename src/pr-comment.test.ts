import { describe, expect, it } from "vitest";
import { commentContainsSecrets, formatPrComment, PR_COMMENT_MARKER } from "./pr-comment.js";
import type { DiffReport, HealthReport } from "./types.js";

const check: HealthReport = {
  scannedAt: "2026-12-21T00:00:00.000Z",
  root: "/repo",
  files: ["/repo/mcp.json"],
  servers: [
    {
      name: "notes",
      file: "/repo/mcp.json",
      transport: "stdio",
      status: "ok",
      scope: "project",
      findings: [{ severity: "ok", code: "PROBE_OK", message: "stdio initialize handshake succeeded" }],
      probe: { timing: { handshakeMs: 12, catalogMs: 8, totalMs: 21 } },
    },
    {
      name: "broken",
      file: "/repo/mcp.json",
      transport: "http",
      status: "fail",
      scope: "project",
      findings: [
        {
          severity: "fail",
          code: "PROBE_FAILED",
          message: "fetch failed: ECONNREFUSED",
          failureClass: "transport_drop",
          server: "broken",
          file: "/repo/mcp.json",
        },
      ],
      probe: {
        timing: { handshakeMs: 4, catalogMs: 0, totalMs: 4 },
        failureClass: "transport_drop",
      },
    },
  ],
  summary: {
    ok: 1,
    warn: 0,
    fail: 1,
    files: 1,
    servers: 2,
    skipped: 0,
    configWarnings: 0,
  },
};

const diff: DiffReport = {
  scannedAt: "2026-12-21T00:00:00.000Z",
  root: "/repo",
  lockfile: "/repo/mcp-health.lock.json",
  changes: [
    {
      severity: "fail",
      code: "SCHEMA_BREAKING",
      message: "Tool echo on notes: Parameter path was removed",
      breaking: true,
    },
  ],
  probes: [],
  summary: {
    ok: 0,
    warn: 0,
    fail: 1,
    added: 0,
    removed: 0,
    changed: 1,
    breaking: 1,
    suspicious: 0,
    servers: 1,
  },
};

describe("formatPrComment", () => {
  it("renders one marked comment with health, latency, and drift", () => {
    const markdown = formatPrComment({ check, diff, checkExitCode: 2, diffExitCode: 2 });
    expect(markdown.startsWith(PR_COMMENT_MARKER)).toBe(true);
    expect(markdown).toContain("## mcp-health");
    expect(markdown).toContain("1 ok, 0 warn, 1 fail (exit 2)");
    expect(markdown).toContain("| notes | OK | stdio | 12ms | 8ms | 21ms | — |");
    expect(markdown).toContain("transport_drop");
    expect(markdown).toContain("SCHEMA_BREAKING");
    expect(markdown).toContain("Parameter path was removed");
    expect(commentContainsSecrets(markdown)).toBe(false);
  });

  it("says drift was skipped when no lockfile is present", () => {
    const markdown = formatPrComment({ check });
    expect(markdown).toContain("No lockfile was present");
    expect(markdown).not.toContain("SCHEMA_BREAKING");
  });
});
