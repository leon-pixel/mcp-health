import type { ProbeFailureClass } from "./types.js";

const OK_CODES = new Set([
  "PROBE_OK",
  "TOOLS_OK",
  "RESOURCES_OK",
  "PROMPTS_OK",
  "EMPTY_TOOLS",
  "HEALTHY",
]);

/**
 * Map a probe finding onto a stable failure category.
 * Finding codes stay the same; this is extra structured context.
 */
export function classifyProbeFailure(
  code: string,
  message: string,
): ProbeFailureClass | undefined {
  if (OK_CODES.has(code)) return undefined;
  if (code === "PROBE_SKIPPED") return "skipped";
  if (code === "PROBE_HTTP_AUTH" || code === "PROBE_OAUTH") return "auth";
  if (/timed out|timeout|AbortError/i.test(message)) return "timeout";
  if (
    code === "PROBE_NO_RESULT" ||
    /missing result|no (tools|resources|prompts) array|without a (tools|resources|prompts) array/i.test(
      message,
    )
  ) {
    return "invalid_schema";
  }
  if (/server exited|exited \(|signal /i.test(message)) return "crash";
  if (code === "PROBE_INIT_ERROR" || /initialize error/i.test(message)) {
    return "protocol_error";
  }
  if (code === "PROBE_HTTP_ERROR" || /failed with status 5\d\d/.test(message)) {
    return "http_error";
  }
  if (code === "PROBE_HTTP_REACHABLE") return "invalid_schema";
  if (
    /ECONNREFUSED|ECONNRESET|EPIPE|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|fetch failed|socket hang up|UND_ERR|HTTP probe produced no response|exceeded 1MB/i.test(
      message,
    )
  ) {
    return "transport_drop";
  }
  if (
    code === "TOOLS_LIST_FAILED" ||
    code === "RESOURCES_LIST_FAILED" ||
    code === "PROMPTS_LIST_FAILED"
  ) {
    if (/unauthorized/i.test(message)) return "auth";
    if (/error:/i.test(message)) return "protocol_error";
    return "invalid_schema";
  }
  if (code === "PROBE_FAILED") return "transport_drop";
  return undefined;
}

const FAILURE_RANK: Record<ProbeFailureClass, number> = {
  skipped: 1,
  timeout: 5,
  transport_drop: 5,
  auth: 4,
  invalid_schema: 3,
  crash: 5,
  protocol_error: 4,
  http_error: 4,
};

/** Worst failure class among probe findings, if any. */
export function worstFailureClass(
  classes: Array<ProbeFailureClass | undefined>,
): ProbeFailureClass | undefined {
  let worst: ProbeFailureClass | undefined;
  for (const item of classes) {
    if (!item) continue;
    if (!worst || FAILURE_RANK[item] >= FAILURE_RANK[worst]) worst = item;
  }
  return worst;
}
