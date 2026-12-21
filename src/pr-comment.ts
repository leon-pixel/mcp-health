import type { DiffReport, HealthReport } from "./types.js";

export const PR_COMMENT_MARKER = "<!-- mcp-health-pr-comment -->";

function cell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function statusLabel(status: string): string {
  if (status === "fail") return "FAIL";
  if (status === "warn") return "WARN";
  return "OK";
}

function exitFromSummary(report: HealthReport): number {
  if (report.summary.fail > 0) return 2;
  const configFail = report.servers.some(
    (server) => server.name.startsWith("(") && server.status === "fail",
  );
  if (configFail) return 2;
  if (report.summary.warn > 0 || report.summary.configWarnings > 0) return 1;
  const configWarn = report.servers.some(
    (server) => server.name.startsWith("(") && server.status === "warn",
  );
  if (configWarn) return 1;
  return 0;
}

/** Markdown body for one GitHub pull request comment. No secrets. */
export function formatPrComment(input: {
  check: HealthReport;
  diff?: DiffReport;
  checkExitCode?: number;
  diffExitCode?: number;
}): string {
  const { check, diff } = input;
  const checkExit = input.checkExitCode ?? exitFromSummary(check);
  const lines: string[] = [];
  lines.push(PR_COMMENT_MARKER);
  lines.push("## mcp-health");
  lines.push("");
  lines.push(
    `**Health:** ${check.summary.ok} ok, ${check.summary.warn} warn, ${check.summary.fail} fail (exit ${checkExit})`,
  );
  lines.push("");
  lines.push("| Server | Status | Transport | Handshake | Catalog | Total | Failure |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");

  const servers = check.servers.filter((server) => !server.name.startsWith("("));
  if (servers.length === 0) {
    lines.push("| — | — | — | — | — | — | — |");
  }
  for (const server of servers) {
    const timing = server.probe?.timing;
    lines.push(
      `| ${cell(server.name)} | ${statusLabel(server.status)} | ${cell(server.transport)} | ${
        timing ? `${timing.handshakeMs}ms` : "—"
      } | ${timing ? `${timing.catalogMs}ms` : "—"} | ${
        timing ? `${timing.totalMs}ms` : "—"
      } | ${cell(server.probe?.failureClass ?? "—")} |`,
    );
  }

  const findings = check.servers.flatMap((server) =>
    server.findings.filter((finding) => finding.severity !== "ok"),
  );
  if (findings.length > 0) {
    lines.push("");
    lines.push("### Findings");
    lines.push("");
    for (const finding of findings.slice(0, 30)) {
      const where = finding.server ? ` \`${cell(finding.server)}\`` : "";
      const klass = finding.failureClass ? ` [${finding.failureClass}]` : "";
      lines.push(
        `- **${finding.severity.toUpperCase()}** \`${finding.code}\`${klass}${where}: ${cell(finding.message)}`,
      );
    }
    if (findings.length > 30) {
      lines.push(`- … ${findings.length - 30} more`);
    }
  }

  lines.push("");
  lines.push("### Schema drift");
  lines.push("");
  if (!diff) {
    lines.push("No lockfile was present, so catalog drift was not compared.");
  } else {
    const diffExit = input.diffExitCode ?? (diff.summary.fail > 0 ? 2 : diff.summary.warn > 0 ? 1 : 0);
    lines.push(
      `Compared live catalogs with \`${cell(diff.lockfile)}\` (exit ${diffExit}): ${diff.summary.added} added, ${diff.summary.removed} removed, ${diff.summary.changed} changed, ${diff.summary.breaking} breaking, ${diff.summary.suspicious} suspicious.`,
    );
    if (diff.changes.length === 0) {
      lines.push("");
      lines.push("No catalog drift.");
    } else {
      lines.push("");
      for (const item of diff.changes.slice(0, 40)) {
        const breaking = item.breaking ? " breaking" : "";
        lines.push(
          `- **${item.severity.toUpperCase()}** \`${item.code}\`${breaking}: ${cell(item.message)}`,
        );
      }
      if (diff.changes.length > 40) {
        lines.push(`- … ${diff.changes.length - 40} more`);
      }
    }
  }

  lines.push("");
  lines.push("_Updated in place by the mcp-health GitHub Action._");
  return `${lines.join("\n")}\n`;
}

export function commentContainsSecrets(markdown: string): boolean {
  return /Mcp-Session-Id|Bearer |super-secret|Authorization:/i.test(markdown);
}
