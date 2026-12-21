import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  lockfileContainsSecrets,
  normalizeLockfile,
  normalizeServerCatalog,
  readLockfile,
  stableStringify,
  writeLockfile,
} from "./catalog.js";

describe("catalog lockfile", () => {
  it("sorts servers, tools, resources, and prompts and drops secret fields", () => {
    const zeta = normalizeServerCatalog({
      name: "zeta",
      file: "b.json",
      transport: "stdio",
      tools: [
        {
          name: "write",
          description: "write",
          inputSchema: {
            type: "object",
            properties: { z: { type: "string" }, a: { type: "number" }, token: { type: "string" } },
          },
          env: { TOKEN: "secret" },
        },
        { name: "alpha", description: "first" },
      ],
      resources: [
        { uri: "file://b", name: "B" },
        { uri: "file://a", name: "A", mimeType: "text/plain" },
      ],
      prompts: [
        { name: "review", arguments: [{ name: "b" }, { name: "a", required: true }] },
        { name: "draft" },
      ],
    });
    const alpha = normalizeServerCatalog({
      name: "alpha",
      file: "a.json",
      transport: "http",
      tools: [],
      resources: [],
      prompts: [],
    });
    const lockfile = normalizeLockfile([zeta, alpha]);
    expect(lockfile.servers.map((server) => server.name)).toEqual(["alpha", "zeta"]);
    expect(lockfile.servers[1]?.tools.map((tool) => tool.name)).toEqual(["alpha", "write"]);
    expect(lockfile.servers[1]?.resources.map((item) => item.uri)).toEqual(["file://a", "file://b"]);
    expect(lockfile.servers[1]?.prompts.map((item) => item.name)).toEqual(["draft", "review"]);
    expect(lockfile.servers[1]?.prompts[1]?.arguments?.map((item) => item.name)).toEqual(["a", "b"]);
    const text = stableStringify(lockfile);
    expect(text).not.toContain("secret");
    expect(text).not.toContain("TOKEN");
    expect(lockfileContainsSecrets(text)).toBe(false);
    expect(Object.keys(JSON.parse(text).servers[1].tools[1].inputSchema.properties)).toEqual([
      "a",
      "token",
      "z",
    ]);
  });

  it("round-trips a written lockfile", () => {
    const dir = mkdtempSync(join(tmpdir(), "mcp-health-lock-"));
    const path = join(dir, "mcp-health.lock.json");
    try {
      const lockfile = normalizeLockfile([
        normalizeServerCatalog({
          name: "fixture",
          file: "mcp.json",
          transport: "stdio",
          tools: [{ name: "echo", description: "fixture tool" }],
          resources: [],
          prompts: [],
        }),
      ]);
      writeLockfile(path, lockfile);
      expect(readLockfile(path)).toEqual(lockfile);
      expect(readFileSync(path, "utf8").endsWith("\n")).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
