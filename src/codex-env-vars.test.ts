import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { parseConfigFile } from "./parse.js";
import { formatHuman, formatJson } from "./report.js";
import { runCheck } from "./run.js";
import type { HealthReport } from "./types.js";

const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, "..", "fixtures");

const UNSET_NAME = "MCP_HEALTH_CODEX_ENV_VAR_UNSET_ZZ";
const SET_NAME = "MCP_HEALTH_CODEX_ENV_VAR_SET_ZZ";
const LOCAL_NAME = "MCP_HEALTH_CODEX_ENV_VAR_LOCAL_ZZ";
const REMOTE_NAME = "MCP_HEALTH_CODEX_ENV_VAR_REMOTE_ZZ";
const SECRET = "codex-env-var-secret-do-not-print";

function codes(report: HealthReport): string[] {
  return report.servers.flatMap((server) =>
    server.findings.map((finding) => finding.code),
  );
}

function writeToml(file: string, body: string) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, body);
}

function dumped(report: HealthReport): string {
  return `${formatHuman(report)}\n${formatJson(report)}`;
}

describe("Codex env_vars", () => {
  afterEach(() => {
    delete process.env[UNSET_NAME];
    delete process.env[SET_NAME];
    delete process.env[LOCAL_NAME];
    delete process.env[REMOTE_NAME];
  });

  it("parses string names and { name, source } objects", () => {
    const dir = mkdtempSync(join(tmpdir(), "mcp-health-codex-env-vars-parse-"));
    const file = join(dir, ".codex", "config.toml");
    try {
      writeToml(
        file,
        [
          "[mcp_servers.tool]",
          'command = "node"',
          'args = ["--version"]',
          `env_vars = ["${UNSET_NAME}", { name = "${LOCAL_NAME}", source = "local" }, { name = "${REMOTE_NAME}", source = "remote" }]`,
          "",
        ].join("\n"),
      );
      const parsed = parseConfigFile(file);
      expect(parsed.format).toBe("codex");
      expect(parsed.servers[0]?.raw.envVars).toEqual([
        UNSET_NAME,
        { name: LOCAL_NAME, source: "local" },
        { name: REMOTE_NAME, source: "remote" },
      ]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("warns on an unset string name and stays quiet when that name is set", async () => {
    const root = mkdtempSync(join(tmpdir(), "mcp-health-codex-env-vars-unset-"));
    const file = join(root, ".codex", "config.toml");
    try {
      delete process.env[UNSET_NAME];
      writeToml(
        file,
        [
          "[mcp_servers.tool]",
          'command = "node"',
          'args = ["--version"]',
          `env_vars = ["${UNSET_NAME}"]`,
          "",
          "[mcp_servers.tool.env]",
          'LOG_LEVEL = "info"',
          "",
        ].join("\n"),
      );
      const before = readFileSync(file, "utf8");
      const unset = await runCheck({ root, includeUserConfig: false, env: {} });
      expect(codes(unset)).toContain("UNRESOLVED_VARIABLE");
      expect(codes(unset)).not.toContain("HEALTHY");
      expect(codes(unset)).not.toContain("PLACEHOLDER_ENV");
      const message = unset.servers[0]?.findings.find(
        (finding) => finding.code === "UNRESOLVED_VARIABLE",
      )?.message;
      expect(message).toContain(UNSET_NAME);
      expect(message).toContain("env_vars");
      expect(unset.summary.fail).toBe(0);
      expect(readFileSync(file, "utf8")).toBe(before);

      process.env[SET_NAME] = SECRET;
      writeToml(
        file,
        [
          "[mcp_servers.tool]",
          'command = "node"',
          'args = ["--version"]',
          `env_vars = ["${SET_NAME}"]`,
          "",
        ].join("\n"),
      );
      const setBefore = readFileSync(file, "utf8");
      const set = await runCheck({ root, includeUserConfig: false, env: {} });
      expect(codes(set)).not.toContain("UNRESOLVED_VARIABLE");
      expect(codes(set)).toContain("HEALTHY");
      expect(dumped(set)).not.toContain(SECRET);
      expect(readFileSync(file, "utf8")).toBe(setBefore);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("checks { name, source = local } and does not flag source = remote", async () => {
    const root = mkdtempSync(join(tmpdir(), "mcp-health-codex-env-vars-source-"));
    const file = join(root, ".codex", "config.toml");
    try {
      delete process.env[LOCAL_NAME];
      delete process.env[REMOTE_NAME];
      writeToml(
        file,
        [
          "[mcp_servers.local]",
          'command = "node"',
          'args = ["--version"]',
          `env_vars = [{ name = "${LOCAL_NAME}", source = "local" }]`,
          "",
          "[mcp_servers.remote]",
          'command = "node"',
          'args = ["--version"]',
          `env_vars = [{ name = "${REMOTE_NAME}", source = "remote" }]`,
          "",
        ].join("\n"),
      );
      const report = await runCheck({ root, includeUserConfig: false, env: {} });
      const byName = new Map(report.servers.map((server) => [server.name, server]));
      expect(byName.get("local")?.findings.map((finding) => finding.code)).toContain(
        "UNRESOLVED_VARIABLE",
      );
      expect(
        byName
          .get("local")
          ?.findings.find((finding) => finding.code === "UNRESOLVED_VARIABLE")
          ?.message,
      ).toContain(LOCAL_NAME);
      expect(byName.get("remote")?.findings.map((finding) => finding.code)).toEqual([
        "HEALTHY",
      ]);
      expect(byName.get("remote")?.findings.map((finding) => finding.code)).not.toContain(
        "UNRESOLVED_VARIABLE",
      );
      expect(dumped(report)).not.toContain(SECRET);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps env checking unchanged and still grades the Codex fixture healthy", async () => {
    const root = mkdtempSync(join(tmpdir(), "mcp-health-codex-env-unchanged-"));
    const file = join(root, ".codex", "config.toml");
    try {
      writeToml(
        file,
        [
          "[mcp_servers.literal]",
          'command = "node"',
          'args = ["--version"]',
          "",
          "[mcp_servers.literal.env]",
          `TOKEN = "${SECRET}"`,
          "",
          "[mcp_servers.placeholder]",
          'command = "node"',
          'args = ["--version"]',
          "",
          "[mcp_servers.placeholder.env]",
          'API_KEY = "your-key-here"',
          "",
        ].join("\n"),
      );
      const report = await runCheck({ root, includeUserConfig: false, env: {} });
      const byName = new Map(report.servers.map((server) => [server.name, server]));
      expect(byName.get("literal")?.findings.map((finding) => finding.code)).toEqual([
        "HEALTHY",
      ]);
      expect(byName.get("placeholder")?.findings.map((finding) => finding.code)).toContain(
        "PLACEHOLDER_ENV",
      );
      expect(codes(report)).not.toContain("UNRESOLVED_VARIABLE");
      expect(dumped(report)).not.toContain(SECRET);

      const fixture = await runCheck({
        root: join(fixtures, "codex"),
        includeUserConfig: false,
      });
      expect(fixture.summary.fail).toBe(0);
      expect(fixture.summary.warn).toBe(0);
      expect(codes(fixture)).toContain("HEALTHY");
      expect(codes(fixture)).not.toContain("UNRESOLVED_VARIABLE");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("checks user config.toml and skips that file with --no-user", async () => {
    const root = mkdtempSync(join(tmpdir(), "mcp-health-codex-env-vars-root-"));
    const home = mkdtempSync(join(tmpdir(), "mcp-health-codex-env-vars-home-"));
    const userFile = join(home, ".codex", "config.toml");
    const projectFile = join(root, ".codex", "config.toml");
    try {
      delete process.env[UNSET_NAME];
      writeToml(
        userFile,
        [
          "[mcp_servers.fromUser]",
          'command = "node"',
          'args = ["--version"]',
          `env_vars = ["${UNSET_NAME}"]`,
          "",
        ].join("\n"),
      );
      writeToml(
        projectFile,
        [
          "[mcp_servers.fromProject]",
          'command = "node"',
          'args = ["--version"]',
          "",
        ].join("\n"),
      );
      const userBefore = readFileSync(userFile, "utf8");
      const included = await runCheck({
        root,
        includeUserConfig: true,
        home,
        env: {},
      });
      const userServer = included.servers.find((server) => server.name === "fromUser");
      expect(userServer?.scope).toBe("user");
      expect(userServer?.findings.map((finding) => finding.code)).toContain(
        "UNRESOLVED_VARIABLE",
      );
      expect(
        included.servers.find((server) => server.name === "fromProject")?.status,
      ).toBe("ok");
      expect(readFileSync(userFile, "utf8")).toBe(userBefore);

      const skipped = await runCheck({
        root,
        includeUserConfig: false,
        home,
        env: {},
      });
      expect(skipped.servers.map((server) => server.name)).toEqual(["fromProject"]);
      expect(skipped.files).toEqual([projectFile]);
      expect(codes(skipped)).not.toContain("UNRESOLVED_VARIABLE");
      expect(readFileSync(userFile, "utf8")).toBe(userBefore);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(home, { recursive: true, force: true });
    }
  });
});
