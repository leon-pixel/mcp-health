#!/usr/bin/env node
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Command, InvalidArgumentError } from "commander";
import {
  diffExitCode,
  formatDiffHuman,
  formatDiffJson,
  runDiff,
} from "./diff.js";
import { formatStarter, resolveStarterClient, starterConfig, writeStarter } from "./init.js";
import { formatPrComment } from "./pr-comment.js";
import { runCheck } from "./run.js";
import { exitCode, formatHuman, formatJson } from "./report.js";
import {
  formatScanPathsHuman,
  formatScanPathsJson,
  runScanPaths,
} from "./scan-paths.js";
import { buildSarif, formatAnnotations } from "./sarif.js";
import {
  formatSnapshotHuman,
  formatSnapshotJson,
  runSnapshot,
  snapshotExitCode,
} from "./snapshot.js";
import type { DiffReport, HealthReport } from "./types.js";
import { VERSION } from "./version.js";

const program = new Command();

/** Positive milliseconds. Rejects NaN, zero, and negatives before a probe can start. */
function parseProbeTimeout(value: string): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new InvalidArgumentError(
      "--probe-timeout value must be a positive number of milliseconds",
    );
  }
  return parsed;
}

program
  .name("mcp-health")
  .description(
    "Scan MCP server configs and report health, missing commands, and unpinned packages",
  )
  .version(VERSION);

program
  .command("check", { isDefault: true })
  .description(
    "Scan a project (or paths) for MCP config issues. Default when no command is given",
  )
  .argument("[root]", "Project root to scan", ".")
  .option("-f, --file <path>", "Specific config file (repeatable)", collect, [])
  .option("--json", "Print JSON report", false)
  .option(
    "--no-user",
    "Skip user-level configs (Cursor, VS Code, Claude Code, Claude Desktop, Continue, Junie, Cline, Roo Code, Gemini CLI, Qwen Code, Antigravity, Kiro, OpenCode, Amazon Q, Amp, Goose, Copilot, Windsurf, Devin, Zed, and Codex)",
  )
  .option(
    "--online",
    "Query npm for package drift, and PyPI for uvx (network required)",
    false,
  )
  .option(
    "--probe",
    "Attempt MCP initialize handshake (spawns local servers briefly)",
    false,
  )
  .option(
    "--probe-timeout <ms>",
    "Probe timeout in milliseconds",
    parseProbeTimeout,
    8000,
  )
  .option(
    "--no-tools",
    "With --probe, skip tools/list, resources/list, and prompts/list",
  )
  .option(
    "--sarif <file>",
    "Write warn and fail findings as SARIF 2.1.0",
  )
  .option(
    "--github-annotations",
    "Print GitHub Actions annotations on stderr",
    false,
  )
  .option(
    "--strict-variables",
    "Fail on ${input:…} and unset ${env:…} instead of warning",
    false,
  )
  .option(
    "--allow-missing",
    "Exit 0 when no MCP config file is found",
    false,
  )
  .option(
    "--recursive",
    "Scan project MCP configs in subdirectories. Skips node_modules, .git, dist, build, vendor, .venv, venv, and target, and does not follow a symlink outside the scan root",
    false,
  )
  .action(
    async (
      root: string,
      opts: {
        file: string[];
        json?: boolean;
        user?: boolean;
        online?: boolean;
        probe?: boolean;
        probeTimeout?: number;
        tools?: boolean;
        sarif?: string;
        githubAnnotations?: boolean;
        strictVariables?: boolean;
        allowMissing?: boolean;
        recursive?: boolean;
      },
    ) => {
      const report = await runCheck({
        root,
        files: opts.file.length
          ? opts.file.map((file) => resolve(process.cwd(), file))
          : undefined,
        includeUserConfig: opts.user !== false,
        online: Boolean(opts.online),
        probe: Boolean(opts.probe),
        probeTimeoutMs: opts.probeTimeout,
        probeListTools: opts.tools !== false,
        strictVariables: Boolean(opts.strictVariables),
        allowMissing: Boolean(opts.allowMissing),
        recursive: Boolean(opts.recursive),
      });

      if (opts.sarif) {
        writeFileSync(
          resolve(opts.sarif),
          `${JSON.stringify(buildSarif(report), null, 2)}\n`,
        );
      }
      if (opts.githubAnnotations) {
        process.stderr.write(formatAnnotations(report));
      }

      process.stdout.write(opts.json ? formatJson(report) : formatHuman(report));
      process.exitCode = exitCode(report);
    },
  );

program
  .command("paths")
  .description(
    "Print the MCP config paths a scan would consider. Missing files are listed as missing. Does not probe, query a registry, or rewrite a file",
  )
  .argument("[root]", "Project root to scan", ".")
  .option("--json", "Print the same list as JSON", false)
  .option(
    "--no-user",
    "Skip user-level configs (Cursor, VS Code, Claude Code, Claude Desktop, Continue, Junie, Cline, Roo Code, Gemini CLI, Qwen Code, Antigravity, Kiro, OpenCode, Amazon Q, Amp, Goose, Copilot, Windsurf, Devin, Zed, and Codex)",
  )
  .option(
    "--recursive",
    "Include nested project MCP configs in subdirectories. Skips node_modules, .git, dist, build, vendor, .venv, venv, and target, and does not follow a symlink outside the scan root",
    false,
  )
  .action(
    (
      root: string,
      opts: {
        json?: boolean;
        user?: boolean;
        recursive?: boolean;
      },
    ) => {
      const report = runScanPaths(root, {
        includeUserConfig: opts.user !== false,
        recursive: Boolean(opts.recursive),
      });
      process.stdout.write(
        opts.json ? formatScanPathsJson(report) : formatScanPathsHuman(report),
      );
    },
  );

function collect(value: string, previous: string[]): string[] {
  return previous.concat([value]);
}

type ScanCliOptions = {
  file: string[];
  json?: boolean;
  user?: boolean;
  probeTimeout?: number;
  recursive?: boolean;
};

function addScanOptions(command: Command): Command {
  return command
    .argument("[root]", "Project root to scan", ".")
    .option("-f, --file <path>", "Specific config file (repeatable)", collect, [])
    .option("--json", "Print JSON report", false)
    .option(
      "--no-user",
      "Skip user-level configs (Cursor, VS Code, Claude Code, Claude Desktop, Continue, Junie, Cline, Roo Code, Gemini CLI, Qwen Code, Antigravity, Kiro, OpenCode, Amazon Q, Amp, Goose, Copilot, Windsurf, Devin, Zed, and Codex)",
    )
    .option(
      "--probe-timeout <ms>",
      "Probe timeout in milliseconds",
      parseProbeTimeout,
      8000,
    )
    .option(
      "--recursive",
      "Scan project MCP configs in subdirectories. Skips node_modules, .git, dist, build, vendor, .venv, venv, and target, and does not follow a symlink outside the scan root",
      false,
    );
}

addScanOptions(
  program
    .command("snapshot")
    .description(
      "Probe MCP servers and write a deterministic catalog lockfile (tools, resources, prompts)",
    )
    .option(
      "--output <file>",
      "Lockfile path (default mcp-health.lock.json under the scan root)",
    )
    .option("--lockfile <file>", "Same as --output"),
).action(
  async (
    root: string,
    opts: ScanCliOptions & { output?: string; lockfile?: string },
  ) => {
    try {
      const result = await runSnapshot({
        root,
        files: opts.file.length
          ? opts.file.map((file) => resolve(process.cwd(), file))
          : undefined,
        includeUserConfig: opts.user !== false,
        recursive: Boolean(opts.recursive),
        probeTimeoutMs: opts.probeTimeout,
        output: opts.output,
        lockfile: opts.lockfile,
      });
      process.stdout.write(opts.json ? formatSnapshotJson(result) : formatSnapshotHuman(result));
      process.exitCode = snapshotExitCode(result);
    } catch (err) {
      process.stderr.write(`mcp-health: ${err instanceof Error ? err.message : String(err)}\n`);
      process.exitCode = 2;
    }
  },
);

addScanOptions(
  program
    .command("diff")
    .description(
      "Probe MCP servers and compare live catalogs against a snapshot lockfile",
    )
    .option(
      "--lockfile <file>",
      "Lockfile path (default mcp-health.lock.json under the scan root)",
    ),
).action(async (root: string, opts: ScanCliOptions & { lockfile?: string }) => {
  const report = await runDiff({
    root,
    files: opts.file.length
      ? opts.file.map((file) => resolve(process.cwd(), file))
      : undefined,
    includeUserConfig: opts.user !== false,
    recursive: Boolean(opts.recursive),
    probeTimeoutMs: opts.probeTimeout,
    lockfile: opts.lockfile,
  });
  process.stdout.write(opts.json ? formatDiffJson(report) : formatDiffHuman(report));
  process.exitCode = diffExitCode(report);
});

program
  .command("pr-comment")
  .description("Print a Markdown pull request comment from check and optional diff JSON")
  .requiredOption("--check-json <file>", "Health report JSON from check --json")
  .option("--diff-json <file>", "Diff report JSON from diff --json")
  .action((opts: { checkJson: string; diffJson?: string }) => {
    const check = JSON.parse(readFileSync(opts.checkJson, "utf8")) as HealthReport;
    const diff = opts.diffJson
      ? (JSON.parse(readFileSync(opts.diffJson, "utf8")) as DiffReport)
      : undefined;
    process.stdout.write(
      formatPrComment({
        check,
        diff,
        checkExitCode: exitCode(check),
      }),
    );
  });

program
  .command("init")
  .description(
    "Print a starter project MCP config and the path it belongs in. Does not create or modify a file unless --write is set",
  )
  .argument(
    "[client]",
    "Client to print: cursor (default, .cursor/mcp.json), vscode (.vscode/mcp.json, servers), antigravity (.agents/mcp_config.json, serverUrl), claude (.mcp.json, type http), devin (.devin/mcp_config.json), zed (.zed/settings.json, context_servers), or codex (.codex/config.toml, mcp_servers)",
  )
  .option(
    "--client <name>",
    "Same as the client argument: cursor, vscode, antigravity, claude, devin, zed, or codex",
  )
  .option(
    "--write",
    "Create the file only when that path does not exist, then print the path. An existing file is left unchanged and the command exits 1",
    false,
  )
  .action((client: string | undefined, opts: { client?: string; write?: boolean }) => {
    const resolved = resolveStarterClient(client, opts.client);
    if (!resolved.ok) {
      process.stderr.write(`mcp-health: ${resolved.message}\n`);
      process.exitCode = 1;
      return;
    }
    const starter = starterConfig(resolved.client);
    if (!opts.write) {
      process.stdout.write(formatStarter(starter));
      return;
    }
    const written = writeStarter(process.cwd(), starter);
    if (!written.ok) {
      process.stderr.write(`mcp-health: ${written.message}\n`);
      process.exitCode = 1;
      return;
    }
    process.stdout.write(`${starter.path}\n`);
  });

await program.parseAsync(process.argv);
