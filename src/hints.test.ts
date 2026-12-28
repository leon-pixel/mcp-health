import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  authEnvUnsetHint,
  commandNotFoundHint,
  emptyServerMapName,
  emptyServersHint,
  emptyToolsHint,
  mcpServersIgnoredHint,
  missingTransportTypeHint,
  noTransportHint,
  npxNoPackageHint,
  parseErrorHint,
  placeholderArgHint,
  placeholderEnvHint,
  probeFailedHint,
  schemaErrorHint,
  schemaPathFromError,
  scriptNotFoundHint,
  toolsListFailedHint,
  unpinnedPackageHint,
  unresolvedVariableHint,
} from "./hints.js";
import { exitCode, formatHuman, formatJson } from "./report.js";
import { runCheck } from "./run.js";
import { buildSarif, formatAnnotations } from "./sarif.js";
import type { HealthReport } from "./types.js";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..");

const SECRET = "YOUR_SUPER_SECRET_VALUE";
const ARG_SECRET = "ARG_SECRET_DO_NOT_PRINT";
const QUERY_SECRET = "QUERY_SECRET_DO_NOT_PRINT";
const HEADER_SECRET = "YOUR_HEADER_SECRET";
const AUTH_SECRET = "your-client-secret";
const REAL_TOKEN = "real-token-not-a-placeholder";
const BAD_URL = "not a url";
const PLACEHOLDER_ARG_VALUE = "YOUR_ARG_SECRET_DO_NOT_PRINT";
const AUTH_ENV_NAME = "MCP_HEALTH_HINT_AUTH_UNSET_ZZ";
const UNRESOLVED_ENV_NAME = "MCP_HEALTH_HINT_UNRESOLVED_ZZ";
const SCHEMA_SECRET = "SCHEMA_SECRET_DO_NOT_PRINT";
const PARSE_SECRET = "PARSE_SECRET_DO_NOT_PRINT";
const PROBE_ENV_SECRET = "PROBE_ENV_SECRET_DO_NOT_PRINT";
const PROBE_HEADER_SECRET = "PROBE_HEADER_SECRET_DO_NOT_PRINT";

const FINDING_KEYS = ["code", "file", "hint", "message", "server", "severity"];

function writeJson(dir: string, relative: string, value: unknown): string {
  const file = join(dir, relative);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
  return file;
}

function hintFor(
  report: HealthReport,
  server: string,
  code: string,
): string {
  const finding = report.servers
    .find((row) => row.name === server)
    ?.findings.find((item) => item.code === code);
  return finding?.hint ?? "";
}

function dumped(report: HealthReport): string {
  return `${formatHuman(report)}\n${formatJson(report)}\n${formatAnnotations(report)}\n${JSON.stringify(buildSarif(report))}`;
}

describe("hint sentences", () => {
  it("drops floating tags and keeps a package spec on one line", () => {
    expect(unpinnedPackageHint("@modelcontextprotocol/server-memory")).toBe(
      'Change the package argument to "@modelcontextprotocol/server-memory@<version>".',
    );
    expect(unpinnedPackageHint("server-memory@latest")).toBe(
      'Change the package argument to "server-memory@<version>".',
    );
    expect(unpinnedPackageHint("server-memory@NEXT")).toBe(
      'Change the package argument to "server-memory@<version>".',
    );
    expect(unpinnedPackageHint("@scope/name@*")).toBe(
      'Change the package argument to "@scope/name@<version>".',
    );
    expect(unpinnedPackageHint('we"ird')).toBe(
      'Change the package argument to "we\\"ird@<version>".',
    );
    expect(commandNotFoundHint("bad\nbinary")).toBe(
      'Install "bad binary" so it is on PATH, or change "command" to a program that is already installed.',
    );
    expect(placeholderEnvHint("API KEY")).toBe(
      'Replace env "API KEY" with a real value.',
    );
    expect(placeholderEnvHint("API_KEY")).toContain('"${env:API_KEY}"');
    expect(noTransportHint()).toContain('"command"');
    expect(missingTransportTypeHint()).toContain('"type": "http"');
    expect(scriptNotFoundHint("./nope.mjs")).toBe(
      'Create "./nope.mjs", or change the script argument to a file that exists.',
    );
    expect(scriptNotFoundHint("bad\nscript.mjs")).toBe(
      'Create "bad script.mjs", or change the script argument to a file that exists.',
    );
    expect(npxNoPackageHint("npx")).toBe(
      'Add a package argument such as "package@<version>" to the "npx" args.',
    );
    expect(npxNoPackageHint("/usr/bin/npx.cmd")).toBe(
      'Add a package argument such as "package@<version>" to the "npx" args.',
    );
    expect(npxNoPackageHint("npm")).toBe(
      'Add a package argument such as "package@<version>" after "exec".',
    );
    expect(placeholderArgHint([1])).toBe("Replace args[1] with a real value.");
    expect(placeholderArgHint([1, 3])).toBe(
      "Replace args[1] and args[3] with real values.",
    );
    expect(placeholderArgHint([0, 2, 4])).toBe(
      "Replace args[0], args[2], and args[4] with real values.",
    );
    expect(unresolvedVariableHint(["${env:TOKEN} in env.TOKEN"])).toBe(
      "Resolve ${env:TOKEN} in env.TOKEN, or replace that variable with a literal value.",
    );
    expect(
      unresolvedVariableHint(["${input:script} in args[0]", "${env:TOKEN} in env.TOKEN"]),
    ).toBe(
      "Resolve ${input:script} in args[0]; ${env:TOKEN} in env.TOKEN, or replace those variables with literal values.",
    );
    expect(authEnvUnsetHint("MCP_TOKEN")).toBe(
      'Set "MCP_TOKEN" in the environment, or change the auth env name to a variable that is set.',
    );
    expect(mcpServersIgnoredHint(".mcp.json")).toBe('Move mcpServers to ".mcp.json".');
    expect(mcpServersIgnoredHint("~/.claude.json")).toBe(
      'Move mcpServers to "~/.claude.json".',
    );
    expect(
      schemaPathFromError(
        "mcpServers.api.env.PORT: Invalid input: expected string, received number",
      ),
    ).toBe("mcpServers.api.env.PORT");
    expect(schemaPathFromError("mcp_servers.api.env values must be strings")).toBe(
      "mcp_servers.api.env",
    );
    expect(schemaPathFromError("mcp_servers must be a table of servers")).toBe(
      "mcp_servers",
    );
    expect(
      schemaErrorHint(
        ".cursor/mcp.json",
        "mcpServers.api.env.PORT: Invalid input: expected string, received number",
      ),
    ).toBe(
      'Change mcpServers.api.env.PORT in ".cursor/mcp.json" so it matches the expected type.',
    );
    expect(schemaErrorHint("mcp.json", "MCP config failed schema validation")).toBe(
      'Fix the schema error in "mcp.json".',
    );
    expect(parseErrorHint(".cursor/mcp.json", "Invalid JSON in .cursor/mcp.json: boom")).toBe(
      'Fix the JSON syntax in ".cursor/mcp.json".',
    );
    expect(parseErrorHint("config.toml", "Invalid TOML in config.toml: boom")).toBe(
      'Fix the TOML syntax in "config.toml".',
    );
    expect(parseErrorHint("config.yaml", "Invalid YAML in config.yaml: boom")).toBe(
      'Fix the YAML syntax in "config.yaml".',
    );
    expect(emptyServerMapName(".cursor/mcp.json", "mcpServers")).toBe("mcpServers");
    expect(emptyServerMapName(".vscode/mcp.json", "servers")).toBe("servers");
    expect(emptyServerMapName(".zed/settings.json", "contextServers")).toBe(
      "context_servers",
    );
    expect(emptyServerMapName(".codex/config.toml", "codex")).toBe("mcp_servers");
    expect(emptyServerMapName("opencode.json", "opencode")).toBe("mcp");
    expect(emptyServerMapName("config.yaml", "goose")).toBe("extensions");
    expect(emptyServerMapName(".amp/settings.json", "mcpServers")).toBe(
      "amp.mcpServers",
    );
    expect(emptyServersHint("mcp.json", "mcpServers")).toBe(
      'Add a server to the empty mcpServers map in "mcp.json".',
    );
    expect(emptyToolsHint()).toBe(
      "Add a tool, or rerun --probe with --no-tools to skip the tools/list step.",
    );
    expect(toolsListFailedHint()).toBe(
      "Fix the server so the tools/list probe step succeeds, or rerun with --no-tools.",
    );
    expect(probeFailedHint()).toBe(
      "Fix the server so the initialize probe step succeeds, then rerun --probe.",
    );
  });
});

describe("copy-paste fixes", () => {
  it("prints one hint per common code and does not rewrite configs", async () => {
    const root = mkdtempSync(join(tmpdir(), "mcp-health-hints-"));
    const cursorFile = writeJson(root, ".cursor/mcp.json", {
      mcpServers: {
        "broken-binary": {
          command: "definitely-not-a-real-mcp-binary-xyz",
          args: ["--token", ARG_SECRET],
        },
        unpinned: {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-memory"],
        },
        floating: {
          command: "npx",
          args: ["-y", "server-memory@latest"],
        },
        "floating-next": {
          command: "npx",
          args: ["server-memory@NEXT"],
        },
        "from-spec": {
          command: "uvx",
          args: ["--from", "mcp-server-git", "ignored-package"],
        },
        "no-transport": {
          env: {
            API_KEY: SECRET,
            "API KEY": "your-key-here",
            BLANK: "",
            OK: REAL_TOKEN,
          },
        },
        "bad-url": { url: BAD_URL },
        "bad-protocol": {
          url: `ftp://example.com/mcp?token=${QUERY_SECRET}`,
        },
        header: {
          url: "https://example.com/mcp",
          headers: { Authorization: `Bearer ${HEADER_SECRET}` },
        },
        auth: {
          url: "https://example.com/mcp",
          auth: { CLIENT_SECRET: AUTH_SECRET },
        },
        "env-file": {
          command: "node",
          args: ["--version"],
          envFile: ".env.missing-mcp-health",
        },
        healthy: { command: "node", args: ["--version"] },
      },
    });
    const claudeFile = writeJson(root, ".mcp.json", {
      mcpServers: {
        "needs-type": { url: "https://example.com/mcp" },
      },
    });
    const geminiFile = writeJson(root, ".gemini/settings.json", {
      mcpServers: { "gemini-bad": { httpUrl: "::::" } },
    });
    const windsurfFile = writeJson(root, ".windsurf/mcp_config.json", {
      mcpServers: { "windsurf-bad": { serverUrl: "not-a-server-url" } },
    });
    const before = [cursorFile, claudeFile, geminiFile, windsurfFile].map((file) =>
      readFileSync(file),
    );

    try {
      const report = await runCheck({ root, includeUserConfig: false });
      expect([cursorFile, claudeFile, geminiFile, windsurfFile].map((file) =>
        readFileSync(file),
      )).toEqual(before);
      expect(exitCode(report)).toBe(2);

      const expectHint = (server: string, code: string, hint: string) => {
        expect(hintFor(report, server, code)).toBe(hint);
      };

      const commandHint = commandNotFoundHint(
        "definitely-not-a-real-mcp-binary-xyz",
      );
      expectHint("broken-binary", "COMMAND_NOT_FOUND", commandHint);
      expectHint(
        "unpinned",
        "UNPINNED_PACKAGE",
        'Change the package argument to "@modelcontextprotocol/server-memory@<version>".',
      );
      expectHint(
        "floating",
        "UNPINNED_PACKAGE",
        'Change the package argument to "server-memory@<version>".',
      );
      expectHint(
        "floating-next",
        "UNPINNED_PACKAGE",
        'Change the package argument to "server-memory@<version>".',
      );
      expectHint(
        "from-spec",
        "UNPINNED_PACKAGE",
        'Change the package argument to "mcp-server-git@<version>".',
      );
      expect(hintFor(report, "from-spec", "UNPINNED_PACKAGE")).not.toContain(
        "ignored-package",
      );
      expectHint("bad-url", "BAD_URL", badUrl("url"));
      expectHint(
        "bad-protocol",
        "BAD_URL_PROTOCOL",
        'Replace the ftp: value of "url" with a supported URL such as "https://example.com/mcp".',
      );
      expectHint("gemini-bad", "BAD_URL", badUrl("httpUrl"));
      expectHint("windsurf-bad", "BAD_URL", badUrl("serverUrl"));
      expectHint(
        "no-transport",
        "PLACEHOLDER_ENV",
        'Replace env "API_KEY" with a real value, or paste "API_KEY": "${env:API_KEY}".',
      );
      const envHints = report.servers
        .find((server) => server.name === "no-transport")
        ?.findings.filter((finding) => finding.code === "PLACEHOLDER_ENV")
        .map((finding) => finding.hint);
      expect(envHints).toEqual([
        'Replace env "API_KEY" with a real value, or paste "API_KEY": "${env:API_KEY}".',
        'Replace env "API KEY" with a real value.',
        'Replace env "BLANK" with a real value, or paste "BLANK": "${env:BLANK}".',
      ]);
      expectHint("no-transport", "NO_TRANSPORT", noTransportHint());
      expectHint(
        "header",
        "PLACEHOLDER_HEADER",
        'Replace headers "Authorization" with a real value, or paste "Authorization": "${env:Authorization}".',
      );
      expectHint(
        "auth",
        "PLACEHOLDER_HEADER",
        'Replace auth "CLIENT_SECRET" with a real value, or paste "CLIENT_SECRET": "${env:CLIENT_SECRET}".',
      );
      expectHint(
        "env-file",
        "ENV_FILE_MISSING",
        'Create ".env.missing-mcp-health", or set "envFile" to a file that exists.',
      );
      expectHint("needs-type", "MISSING_TRANSPORT_TYPE", missingTransportTypeHint());

      const broken = report.servers.find((server) => server.name === "broken-binary");
      const commandFinding = broken?.findings.find(
        (finding) => finding.code === "COMMAND_NOT_FOUND",
      );
      expect(commandFinding?.message).toBe(
        "Command not found on PATH: definitely-not-a-real-mcp-binary-xyz",
      );
      expect(Object.keys(commandFinding ?? {}).sort()).toEqual(FINDING_KEYS);
      expect(broken).toMatchObject({
        transport: "stdio",
        status: "fail",
        scope: "project",
      });

      const healthy = report.servers.find((server) => server.name === "healthy");
      expect(healthy?.findings.map((finding) => finding.code)).toEqual(["HEALTHY"]);
      expect(healthy?.findings[0]).not.toHaveProperty("hint");
      expect(Object.keys(healthy?.findings[0] ?? {}).sort()).not.toContain("hint");

      const text = formatHuman(report);
      expect(text).toContain(
        `    - FAIL COMMAND_NOT_FOUND: Command not found on PATH: definitely-not-a-real-mcp-binary-xyz\n      ${commandHint}`,
      );
      expect(text).toContain(
        `    - WARN UNPINNED_PACKAGE: Package "@modelcontextprotocol/server-memory" is not version-pinned (recommend name@version)\n      Change the package argument to "@modelcontextprotocol/server-memory@<version>".`,
      );
      expect(text).toContain(
        `    - FAIL BAD_URL: Invalid URL: ${BAD_URL}\n      ${badUrl("url")}`,
      );
      expect(text).toContain(
        `    - FAIL NO_TRANSPORT: Server has neither command nor url\n      ${noTransportHint()}`,
      );
      expect(text).toContain(
        `    - FAIL MISSING_TRANSPORT_TYPE: Claude Code skips a url entry with no type. Add "type": "http", "sse", or "ws".\n      ${missingTransportTypeHint()}`,
      );

      const json = JSON.parse(formatJson(report)) as HealthReport;
      expect(
        json.servers
          .find((server) => server.name === "unpinned")
          ?.findings.find((finding) => finding.code === "UNPINNED_PACKAGE")?.hint,
      ).toContain("@modelcontextprotocol/server-memory@<version>");
      expect(
        json.servers.find((server) => server.name === "healthy")?.findings[0],
      ).not.toHaveProperty("hint");

      const sarif = buildSarif(report) as {
        runs: Array<{ results: Array<{ ruleId: string; message: { text: string } }> }>;
      };
      const sarifText = (rule: string, server: string) =>
        sarif.runs[0]?.results.find(
          (result) =>
            result.ruleId === rule && result.message.text.startsWith(`${server}:`),
        )?.message.text ?? "";
      expect(sarifText("COMMAND_NOT_FOUND", "broken-binary")).toContain(commandHint);
      expect(sarifText("UNPINNED_PACKAGE", "unpinned")).toContain(
        '"@modelcontextprotocol/server-memory@<version>"',
      );
      expect(sarifText("BAD_URL", "bad-url")).toContain(badUrl("url"));
      expect(sarifText("BAD_URL_PROTOCOL", "bad-protocol")).toContain("ftp:");
      expect(sarifText("PLACEHOLDER_ENV", "no-transport")).toContain("API_KEY");
      expect(sarifText("PLACEHOLDER_HEADER", "header")).toContain("Authorization");
      expect(sarifText("ENV_FILE_MISSING", "env-file")).toContain(
        ".env.missing-mcp-health",
      );
      expect(sarifText("NO_TRANSPORT", "no-transport")).toContain(noTransportHint());
      expect(sarifText("MISSING_TRANSPORT_TYPE", "needs-type")).toContain(
        '"type": "http"',
      );
      expect(sarif.runs[0]?.results.some((result) => result.ruleId === "HEALTHY")).toBe(
        false,
      );

      const notes = formatAnnotations(report);
      expect(notes).toContain(commandHint);
      expect(notes).toContain("::error ");
      expect(notes).toContain("::warning ");
      expect(notes).toContain('"type": "http"');

      const rendered = dumped(report);
      for (const secret of [SECRET, ARG_SECRET, QUERY_SECRET, HEADER_SECRET, AUTH_SECRET, REAL_TOKEN]) {
        expect(rendered, secret).not.toContain(secret);
      }
      expect(hintFor(report, "bad-url", "BAD_URL")).not.toContain(BAD_URL);
      expect(hintFor(report, "bad-protocol", "BAD_URL_PROTOCOL")).not.toContain(
        QUERY_SECRET,
      );
      expect(hintFor(report, "floating", "UNPINNED_PACKAGE")).not.toContain("@latest");
      expect(hintFor(report, "floating-next", "UNPINNED_PACKAGE")).not.toContain("NEXT");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("prints one hint per remaining first-run code and does not rewrite configs", async () => {
    const root = mkdtempSync(join(tmpdir(), "mcp-health-hints-first-run-"));
    const home = mkdtempSync(join(tmpdir(), "mcp-health-hints-first-run-home-"));
    const previousAuth = process.env[AUTH_ENV_NAME];
    const previousUnresolved = process.env[UNRESOLVED_ENV_NAME];
    delete process.env[AUTH_ENV_NAME];
    delete process.env[UNRESOLVED_ENV_NAME];
    const cursorFile = writeJson(root, ".cursor/mcp.json", {
      mcpServers: {
        "missing-script": {
          command: "node",
          args: ["./nope.mjs"],
        },
        "npx-no-pkg": {
          command: "npx",
          args: ["-y"],
        },
        "npm-no-pkg": {
          command: "npm",
          args: ["exec", "--yes"],
        },
        "placeholder-arg": {
          command: "node",
          args: ["--version", PLACEHOLDER_ARG_VALUE, "REPLACE_ME"],
        },
        unresolved: {
          command: "node",
          args: ["--version"],
          env: { TOKEN: `\${env:${UNRESOLVED_ENV_NAME}}` },
        },
        "auth-env": {
          url: "https://example.com/mcp",
          bearerTokenEnvVar: AUTH_ENV_NAME,
        },
        healthy: { command: "node", args: ["--version"] },
      },
    });
    const settingsFile = writeJson(root, ".claude/settings.json", {
      mcpServers: {
        misplaced: {
          command: "node",
          args: ["--version"],
          env: { API_KEY: SECRET },
        },
      },
    });
    const userSettings = writeJson(home, ".claude/settings.json", {
      mcpServers: {
        "user-misplaced": { command: "node", args: ["--version"] },
      },
    });
    const before = [cursorFile, settingsFile, userSettings].map((file) =>
      readFileSync(file),
    );

    try {
      const report = await runCheck({
        root,
        includeUserConfig: true,
        home,
        env: {},
      });
      expect(
        [cursorFile, settingsFile, userSettings].map((file) => readFileSync(file)),
      ).toEqual(before);
      expect(exitCode(report)).toBe(2);

      const expectHint = (server: string, code: string, hint: string) => {
        expect(hintFor(report, server, code)).toBe(hint);
      };

      const scriptHint = scriptNotFoundHint("./nope.mjs");
      const npxHint = npxNoPackageHint("npx");
      const npmHint = npxNoPackageHint("npm");
      const argHint = placeholderArgHint([1, 2]);
      const unresolvedHint = unresolvedVariableHint([
        `\${env:${UNRESOLVED_ENV_NAME}} in env.TOKEN`,
      ]);
      const authHint = authEnvUnsetHint(AUTH_ENV_NAME);
      const projectIgnoredHint = mcpServersIgnoredHint(".mcp.json");
      const userIgnoredHint = mcpServersIgnoredHint("~/.claude.json");

      expectHint("missing-script", "SCRIPT_NOT_FOUND", scriptHint);
      expectHint("npx-no-pkg", "NPX_NO_PACKAGE", npxHint);
      expectHint("npm-no-pkg", "NPX_NO_PACKAGE", npmHint);
      expectHint("placeholder-arg", "PLACEHOLDER_ARG", argHint);
      expectHint("unresolved", "UNRESOLVED_VARIABLE", unresolvedHint);
      expectHint("auth-env", "AUTH_ENV_UNSET", authHint);

      const ignored = report.servers.find(
        (server) => server.file === settingsFile,
      );
      expect(ignored?.findings[0]?.code).toBe("MCP_SERVERS_IGNORED");
      expect(ignored?.findings[0]?.hint).toBe(projectIgnoredHint);
      const userIgnored = report.servers.find(
        (server) => server.file === userSettings,
      );
      expect(userIgnored?.findings[0]?.code).toBe("MCP_SERVERS_IGNORED");
      expect(userIgnored?.findings[0]?.hint).toBe(userIgnoredHint);

      const scriptFinding = report.servers
        .find((server) => server.name === "missing-script")
        ?.findings.find((finding) => finding.code === "SCRIPT_NOT_FOUND");
      expect(scriptFinding?.message).toBe("Script not found: ./nope.mjs");
      expect(Object.keys(scriptFinding ?? {}).sort()).toEqual(FINDING_KEYS);

      const healthy = report.servers.find((server) => server.name === "healthy");
      expect(healthy?.findings.map((finding) => finding.code)).toEqual(["HEALTHY"]);
      expect(healthy?.findings[0]).not.toHaveProperty("hint");

      const text = formatHuman(report);
      expect(text).toContain(
        `    - FAIL SCRIPT_NOT_FOUND: Script not found: ./nope.mjs\n      ${scriptHint}`,
      );
      expect(text).toContain(
        `    - WARN NPX_NO_PACKAGE: npx/npm exec invoked without a clear package argument\n      ${npxHint}`,
      );
      expect(text).toContain(
        `    - WARN PLACEHOLDER_ARG: Args look like unresolved placeholders\n      ${argHint}`,
      );
      expect(text).toContain(unresolvedHint);
      expect(text).toContain(
        `    - WARN AUTH_ENV_UNSET: Auth env ${AUTH_ENV_NAME} is not set\n      ${authHint}`,
      );
      expect(text).toContain(projectIgnoredHint);
      expect(text).toContain(userIgnoredHint);

      const json = JSON.parse(formatJson(report)) as HealthReport;
      const jsonHint = (server: string, code: string) =>
        json.servers
          .find((row) => row.name === server)
          ?.findings.find((finding) => finding.code === code)?.hint;
      expect(jsonHint("missing-script", "SCRIPT_NOT_FOUND")).toBe(scriptHint);
      expect(jsonHint("npx-no-pkg", "NPX_NO_PACKAGE")).toBe(npxHint);
      expect(jsonHint("placeholder-arg", "PLACEHOLDER_ARG")).toBe(argHint);
      expect(jsonHint("unresolved", "UNRESOLVED_VARIABLE")).toBe(unresolvedHint);
      expect(jsonHint("auth-env", "AUTH_ENV_UNSET")).toBe(authHint);
      expect(
        json.servers.find((server) => server.file === settingsFile)?.findings[0]
          ?.hint,
      ).toBe(projectIgnoredHint);
      expect(
        json.servers.find((server) => server.name === "healthy")?.findings[0],
      ).not.toHaveProperty("hint");
      expect(
        Object.keys(
          json.servers
            .find((server) => server.name === "npx-no-pkg")
            ?.findings.find((finding) => finding.code === "NPX_NO_PACKAGE") ?? {},
        ).sort(),
      ).toEqual(FINDING_KEYS);

      const sarif = buildSarif(report) as {
        runs: Array<{ results: Array<{ ruleId: string; message: { text: string } }> }>;
      };
      const sarifText = (rule: string, needle: string) =>
        sarif.runs[0]?.results.find(
          (result) =>
            result.ruleId === rule && result.message.text.includes(needle),
        )?.message.text ?? "";
      expect(sarifText("SCRIPT_NOT_FOUND", "missing-script")).toContain(scriptHint);
      expect(sarifText("NPX_NO_PACKAGE", "npx-no-pkg")).toContain(npxHint);
      expect(sarifText("NPX_NO_PACKAGE", "npm-no-pkg")).toContain(npmHint);
      expect(sarifText("PLACEHOLDER_ARG", "placeholder-arg")).toContain(argHint);
      expect(sarifText("UNRESOLVED_VARIABLE", "unresolved")).toContain(unresolvedHint);
      expect(sarifText("AUTH_ENV_UNSET", "auth-env")).toContain(authHint);
      expect(sarifText("MCP_SERVERS_IGNORED", projectIgnoredHint)).toContain(
        projectIgnoredHint,
      );
      expect(sarifText("MCP_SERVERS_IGNORED", userIgnoredHint)).toContain(
        userIgnoredHint,
      );
      expect(sarif.runs[0]?.results.some((result) => result.ruleId === "HEALTHY")).toBe(
        false,
      );

      const notes = formatAnnotations(report);
      expect(notes).toContain(scriptHint);
      expect(notes).toContain(npxHint);
      expect(notes).toContain(npmHint);
      expect(notes).toContain(argHint);
      expect(notes).toContain(unresolvedHint);
      expect(notes).toContain(authHint);
      expect(notes).toContain(projectIgnoredHint);
      expect(notes).toContain(userIgnoredHint);
      expect(notes).toContain("::error ");
      expect(notes).toContain("::warning ");

      const rendered = dumped(report);
      for (const secret of [SECRET, PLACEHOLDER_ARG_VALUE, "REPLACE_ME"]) {
        expect(rendered, secret).not.toContain(secret);
      }
      expect(hintFor(report, "placeholder-arg", "PLACEHOLDER_ARG")).not.toContain(
        PLACEHOLDER_ARG_VALUE,
      );
      expect(hintFor(report, "auth-env", "AUTH_ENV_UNSET")).toContain(AUTH_ENV_NAME);
      expect(hintFor(report, "unresolved", "UNRESOLVED_VARIABLE")).toContain(
        UNRESOLVED_ENV_NAME,
      );
    } finally {
      if (previousAuth === undefined) delete process.env[AUTH_ENV_NAME];
      else process.env[AUTH_ENV_NAME] = previousAuth;
      if (previousUnresolved === undefined) delete process.env[UNRESOLVED_ENV_NAME];
      else process.env[UNRESOLVED_ENV_NAME] = previousUnresolved;
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });

  it("prints one hint per schema, parse, empty, and probe code and does not rewrite configs", async () => {
    const schemaRoot = mkdtempSync(join(tmpdir(), "mcp-health-hints-schema-"));
    const parseRoot = mkdtempSync(join(tmpdir(), "mcp-health-hints-parse-"));
    const emptyRoot = mkdtempSync(join(tmpdir(), "mcp-health-hints-empty-"));
    const vscodeRoot = mkdtempSync(join(tmpdir(), "mcp-health-hints-empty-vscode-"));
    const httpRoot = mkdtempSync(join(tmpdir(), "mcp-health-hints-http-"));
    const existingRoot = mkdtempSync(join(tmpdir(), "mcp-health-hints-existing-"));
    const schemaFile = writeJson(schemaRoot, ".cursor/mcp.json", {
      mcpServers: {
        api: {
          command: "node",
          args: ["--version"],
          env: { PORT: 3000, API_KEY: SCHEMA_SECRET },
          headers: { Authorization: `Bearer ${HEADER_SECRET}` },
        },
      },
    });
    const parseFile = join(parseRoot, ".cursor/mcp.json");
    mkdirSync(dirname(parseFile), { recursive: true });
    writeFileSync(
      parseFile,
      `{ "mcpServers": { "api": { "command": "node", "env": { "TOKEN": "${PARSE_SECRET}" } }\n`,
    );
    const emptyFile = writeJson(emptyRoot, "mcp.json", { mcpServers: {} });
    const vscodeFile = writeJson(vscodeRoot, ".vscode/mcp.json", { servers: {} });
    const probeToolsFile = join(repo, "fixtures", "probe-tools", "mcp.json");
    const probeExitFile = join(repo, "fixtures", "probe-exit", "mcp.json");
    const httpFile = writeJson(httpRoot, "mcp.json", {
      mcpServers: {
        remote: {
          url: "http://127.0.0.1:1/mcp",
          headers: { Authorization: `Bearer ${PROBE_HEADER_SECRET}` },
          env: { TOKEN: PROBE_ENV_SECRET },
        },
      },
    });
    const existingFile = writeJson(existingRoot, ".cursor/mcp.json", {
      mcpServers: {
        "broken-binary": {
          command: "definitely-not-a-real-mcp-binary-xyz",
        },
        unpinned: {
          command: "npx",
          args: ["-y", "@modelcontextprotocol/server-memory"],
        },
        "missing-script": {
          command: "node",
          args: ["./nope.mjs"],
        },
      },
    });
    const before = [
      schemaFile,
      parseFile,
      emptyFile,
      vscodeFile,
      probeToolsFile,
      probeExitFile,
      httpFile,
      existingFile,
    ].map((file) => readFileSync(file));

    try {
      const schemaReport = await runCheck({
        root: schemaRoot,
        includeUserConfig: false,
      });
      const parseReport = await runCheck({
        root: parseRoot,
        includeUserConfig: false,
      });
      const emptyReport = await runCheck({
        root: emptyRoot,
        includeUserConfig: false,
      });
      const vscodeReport = await runCheck({
        root: vscodeRoot,
        includeUserConfig: false,
      });
      const toolsReport = await runCheck({
        root: join(repo, "fixtures", "probe-tools"),
        includeUserConfig: false,
        probe: true,
        probeTimeoutMs: 4000,
      });
      const exitReport = await runCheck({
        root: join(repo, "fixtures", "probe-exit"),
        includeUserConfig: false,
        probe: true,
        probeTimeoutMs: 4000,
      });
      const httpReport = await runCheck({
        root: httpRoot,
        includeUserConfig: false,
        probe: true,
        probeTimeoutMs: 4000,
      });
      const existingReport = await runCheck({
        root: existingRoot,
        includeUserConfig: false,
      });

      expect(
        [
          schemaFile,
          parseFile,
          emptyFile,
          vscodeFile,
          probeToolsFile,
          probeExitFile,
          httpFile,
          existingFile,
        ].map((file) => readFileSync(file)),
      ).toEqual(before);

      expect(exitCode(schemaReport)).toBe(2);
      expect(exitCode(parseReport)).toBe(2);
      expect(exitCode(emptyReport)).toBe(1);
      expect(exitCode(toolsReport)).toBe(1);
      expect(exitCode(exitReport)).toBe(2);
      expect(exitCode(httpReport)).toBe(2);

      const schemaFinding = schemaReport.servers
        .flatMap((server) => server.findings)
        .find((finding) => finding.code === "SCHEMA_ERROR");
      const schemaHint = schemaErrorHint(schemaFile, schemaFinding?.message ?? "");
      expect(schemaFinding?.hint).toBe(schemaHint);
      expect(schemaHint).toContain("mcpServers.api.env.PORT");
      expect(schemaHint).toContain(schemaFile);
      expect(schemaHint).not.toContain(SCHEMA_SECRET);
      expect(schemaHint).not.toContain(HEADER_SECRET);

      const parseFinding = parseReport.servers
        .flatMap((server) => server.findings)
        .find((finding) => finding.code === "PARSE_ERROR");
      const parseHint = parseErrorHint(parseFile, parseFinding?.message ?? "");
      expect(parseFinding?.hint).toBe(parseHint);
      expect(parseHint).toContain(parseFile);
      expect(parseHint).not.toContain(PARSE_SECRET);

      const emptyFinding = emptyReport.servers
        .flatMap((server) => server.findings)
        .find((finding) => finding.code === "EMPTY_SERVERS");
      const emptyHint = emptyServersHint(emptyFile, "mcpServers");
      expect(emptyFinding?.hint).toBe(emptyHint);
      expect(emptyHint).toContain("mcpServers");
      expect(emptyHint).toContain(emptyFile);

      const vscodeFinding = vscodeReport.servers
        .flatMap((server) => server.findings)
        .find((finding) => finding.code === "EMPTY_SERVERS");
      expect(vscodeFinding?.hint).toBe(emptyServersHint(vscodeFile, "servers"));

      expect(hintFor(toolsReport, "no-tools", "EMPTY_TOOLS")).toBe(emptyToolsHint());
      expect(hintFor(toolsReport, "tools-error", "TOOLS_LIST_FAILED")).toBe(
        toolsListFailedHint(),
      );
      expect(hintFor(exitReport, "crash", "PROBE_FAILED")).toBe(probeFailedHint());
      expect(hintFor(httpReport, "remote", "PROBE_FAILED")).toBe(probeFailedHint());
      expect(hintFor(toolsReport, "no-tools", "PROBE_OK")).toBe("");
      expect(
        toolsReport.servers
          .find((server) => server.name === "no-tools")
          ?.findings.find((finding) => finding.code === "PROBE_OK"),
      ).not.toHaveProperty("hint");

      expect(hintFor(existingReport, "broken-binary", "COMMAND_NOT_FOUND")).toBe(
        commandNotFoundHint("definitely-not-a-real-mcp-binary-xyz"),
      );
      expect(hintFor(existingReport, "unpinned", "UNPINNED_PACKAGE")).toBe(
        'Change the package argument to "@modelcontextprotocol/server-memory@<version>".',
      );
      expect(hintFor(existingReport, "missing-script", "SCRIPT_NOT_FOUND")).toBe(
        scriptNotFoundHint("./nope.mjs"),
      );

      const schemaText = formatHuman(schemaReport);
      expect(schemaText).toContain(`      ${schemaHint}`);
      expect(formatHuman(parseReport)).toContain(`      ${parseHint}`);
      expect(formatHuman(emptyReport)).toContain(`      ${emptyHint}`);
      expect(formatHuman(toolsReport)).toContain(`      ${emptyToolsHint()}`);
      expect(formatHuman(toolsReport)).toContain(`      ${toolsListFailedHint()}`);
      expect(formatHuman(exitReport)).toContain(`      ${probeFailedHint()}`);
      expect(formatHuman(httpReport)).toContain(`      ${probeFailedHint()}`);

      const schemaJson = JSON.parse(formatJson(schemaReport)) as HealthReport;
      expect(
        schemaJson.servers
          .flatMap((server) => server.findings)
          .find((finding) => finding.code === "SCHEMA_ERROR")?.hint,
      ).toBe(schemaHint);
      const parseJson = JSON.parse(formatJson(parseReport)) as HealthReport;
      expect(
        parseJson.servers
          .flatMap((server) => server.findings)
          .find((finding) => finding.code === "PARSE_ERROR")?.hint,
      ).toBe(parseHint);
      const emptyJson = JSON.parse(formatJson(emptyReport)) as HealthReport;
      expect(
        emptyJson.servers
          .flatMap((server) => server.findings)
          .find((finding) => finding.code === "EMPTY_SERVERS")?.hint,
      ).toBe(emptyHint);
      const probeJson = JSON.parse(formatJson(toolsReport)) as HealthReport;
      expect(
        probeJson.servers
          .find((server) => server.name === "no-tools")
          ?.findings.find((finding) => finding.code === "EMPTY_TOOLS")?.hint,
      ).toBe(emptyToolsHint());

      const schemaSarif = buildSarif(schemaReport) as {
        runs: Array<{ results: Array<{ ruleId: string; message: { text: string } }> }>;
      };
      expect(
        schemaSarif.runs[0]?.results.find((result) => result.ruleId === "SCHEMA_ERROR")
          ?.message.text,
      ).toContain(schemaHint);
      const parseSarif = buildSarif(parseReport) as {
        runs: Array<{ results: Array<{ ruleId: string; message: { text: string } }> }>;
      };
      expect(
        parseSarif.runs[0]?.results.find((result) => result.ruleId === "PARSE_ERROR")
          ?.message.text,
      ).toContain(parseHint);
      const emptySarif = buildSarif(emptyReport) as {
        runs: Array<{ results: Array<{ ruleId: string; message: { text: string } }> }>;
      };
      expect(
        emptySarif.runs[0]?.results.find((result) => result.ruleId === "EMPTY_SERVERS")
          ?.message.text,
      ).toContain(emptyHint);
      const toolsSarif = buildSarif(toolsReport) as {
        runs: Array<{ results: Array<{ ruleId: string; message: { text: string } }> }>;
      };
      expect(
        toolsSarif.runs[0]?.results.find((result) => result.ruleId === "EMPTY_TOOLS")
          ?.message.text,
      ).toContain(emptyToolsHint());
      expect(
        toolsSarif.runs[0]?.results.find(
          (result) => result.ruleId === "TOOLS_LIST_FAILED",
        )?.message.text,
      ).toContain(toolsListFailedHint());
      const exitSarif = buildSarif(exitReport) as {
        runs: Array<{ results: Array<{ ruleId: string; message: { text: string } }> }>;
      };
      expect(
        exitSarif.runs[0]?.results.find((result) => result.ruleId === "PROBE_FAILED")
          ?.message.text,
      ).toContain(probeFailedHint());

      expect(formatAnnotations(schemaReport)).toContain(schemaHint);
      expect(formatAnnotations(parseReport)).toContain(parseHint);
      expect(formatAnnotations(emptyReport)).toContain(emptyHint);
      expect(formatAnnotations(toolsReport)).toContain(emptyToolsHint());
      expect(formatAnnotations(toolsReport)).toContain(toolsListFailedHint());
      expect(formatAnnotations(exitReport)).toContain(probeFailedHint());
      expect(formatAnnotations(httpReport)).toContain(probeFailedHint());

      for (const report of [
        schemaReport,
        parseReport,
        toolsReport,
        exitReport,
        httpReport,
      ]) {
        const hints = report.servers
          .flatMap((server) => server.findings)
          .map((finding) => finding.hint ?? "")
          .join("\n");
        for (const secret of [
          SCHEMA_SECRET,
          PARSE_SECRET,
          HEADER_SECRET,
          PROBE_ENV_SECRET,
          PROBE_HEADER_SECRET,
          "super-secret-tool-token",
        ]) {
          expect(hints, secret).not.toContain(secret);
        }
      }
    } finally {
      rmSync(schemaRoot, { recursive: true, force: true });
      rmSync(parseRoot, { recursive: true, force: true });
      rmSync(emptyRoot, { recursive: true, force: true });
      rmSync(vscodeRoot, { recursive: true, force: true });
      rmSync(httpRoot, { recursive: true, force: true });
      rmSync(existingRoot, { recursive: true, force: true });
    }
  });

  it("keeps exit 1 for a warning and exit 0 when every server is healthy", async () => {
    const warned = mkdtempSync(join(tmpdir(), "mcp-health-hint-warn-"));
    const clean = mkdtempSync(join(tmpdir(), "mcp-health-hint-ok-"));
    try {
      writeJson(warned, "mcp.json", {
        mcpServers: {
          local: {
            command: "node",
            args: ["--version"],
            env: { API_KEY: "your-key-here" },
          },
        },
      });
      writeJson(clean, "mcp.json", {
        mcpServers: { local: { command: "node", args: ["--version"] } },
      });
      const warnReport = await runCheck({ root: warned, includeUserConfig: false });
      expect(exitCode(warnReport)).toBe(1);
      expect(warnReport.summary).toMatchObject({ warn: 1, fail: 0 });
      expect(hintFor(warnReport, "local", "PLACEHOLDER_ENV")).toContain("API_KEY");
      expect(formatHuman(warnReport)).not.toContain("your-key-here");

      const okReport = await runCheck({ root: clean, includeUserConfig: false });
      expect(exitCode(okReport)).toBe(0);
      expect(
        formatHuman(okReport)
          .split("\n")
          .some((line) => line.startsWith("      ")),
      ).toBe(false);
    } finally {
      rmSync(warned, { recursive: true, force: true });
      rmSync(clean, { recursive: true, force: true });
    }
  });

  it("rejects --fix and leaves the config bytes unchanged", () => {
    const root = mkdtempSync(join(tmpdir(), "mcp-health-no-fix-"));
    const file = writeJson(root, "mcp.json", {
      mcpServers: {
        broken: { command: "definitely-not-a-real-mcp-binary-xyz" },
      },
    });
    const before = readFileSync(file);
    const tsx = join(repo, "node_modules", ".bin", "tsx");
    try {
      const help = spawnSync(tsx, [join(repo, "src", "cli.ts"), "check", "--help"], {
        encoding: "utf8",
      });
      expect(help.status).toBe(0);
      expect(help.stdout).not.toContain("--fix");

      const rejected = spawnSync(
        tsx,
        [join(repo, "src", "cli.ts"), "check", "--no-user", "--fix", root],
        { encoding: "utf8" },
      );
      expect(rejected.status).toBe(1);
      expect(`${rejected.stdout}\n${rejected.stderr}`.toLowerCase()).toContain(
        "unknown option",
      );
      expect(readFileSync(file)).toEqual(before);

      const ran = spawnSync(
        tsx,
        [join(repo, "src", "cli.ts"), "check", "--no-user", root],
        { encoding: "utf8" },
      );
      expect(ran.status).toBe(2);
      expect(ran.stdout).toContain(
        'Install "definitely-not-a-real-mcp-binary-xyz" so it is on PATH, or change "command" to a program that is already installed.',
      );
      expect(readFileSync(file)).toEqual(before);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

function badUrl(field: string): string {
  return `Set "${field}" to an absolute URL such as "https://example.com/mcp".`;
}
