import { describe, expect, it } from "vitest";
import { classifyProbeFailure, worstFailureClass } from "./failure.js";

describe("classifyProbeFailure", () => {
  it("maps probe messages onto stable categories and leaves ok codes unclassified", () => {
    expect(classifyProbeFailure("PROBE_OK", "stdio initialize handshake succeeded")).toBeUndefined();
    expect(classifyProbeFailure("TOOLS_OK", "Server exposes 1 tool")).toBeUndefined();
    expect(
      classifyProbeFailure("PROBE_FAILED", "Timed out waiting for JSON-RPC response id 1 (50ms)"),
    ).toBe("timeout");
    expect(classifyProbeFailure("PROBE_FAILED", "fetch failed: ECONNREFUSED")).toBe(
      "transport_drop",
    );
    expect(classifyProbeFailure("PROBE_HTTP_AUTH", "HTTP probe unauthorized (401).")).toBe("auth");
    expect(classifyProbeFailure("PROBE_OAUTH", "HTTP 401 asks the client to sign in with OAuth.")).toBe(
      "auth",
    );
    expect(classifyProbeFailure("PROBE_NO_RESULT", "Initialize response missing result")).toBe(
      "invalid_schema",
    );
    expect(
      classifyProbeFailure("TOOLS_LIST_FAILED", "tools/list result has no tools array"),
    ).toBe("invalid_schema");
    expect(
      classifyProbeFailure("PROBE_FAILED", "Server exited (code 7) before a JSON-RPC response"),
    ).toBe("crash");
    expect(classifyProbeFailure("PROBE_INIT_ERROR", "Initialize error: unsupported")).toBe(
      "protocol_error",
    );
    expect(classifyProbeFailure("PROBE_HTTP_ERROR", "HTTP probe failed with status 503")).toBe(
      "http_error",
    );
    expect(classifyProbeFailure("PROBE_SKIPPED", "No transport to probe")).toBe("skipped");
  });

  it("picks the worst failure class", () => {
    expect(worstFailureClass(["skipped", "timeout"])).toBe("timeout");
    expect(worstFailureClass([undefined, "auth"])).toBe("auth");
    expect(worstFailureClass([])).toBeUndefined();
  });
});
