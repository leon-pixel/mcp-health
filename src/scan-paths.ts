import { resolve } from "node:path";
import { listScanPaths, type LocateOptions, type ScanPathEntry } from "./discover.js";

export type ScanPathReport = {
  root: string;
  paths: ScanPathEntry[];
};

export function runScanPaths(
  root: string,
  options: { includeUserConfig?: boolean; recursive?: boolean } & LocateOptions = {},
): ScanPathReport {
  const absRoot = resolve(root);
  return {
    root: absRoot,
    paths: listScanPaths(absRoot, options),
  };
}

function pad(value: string, width: number): string {
  return value.length >= width ? value : `${value}${" ".repeat(width - value.length)}`;
}

/** Human listing of the same paths `--json` prints. */
export function formatScanPathsHuman(report: ScanPathReport): string {
  if (report.paths.length === 0) return "";
  const lines = report.paths.map((entry) => {
    const presence = entry.exists ? "exists" : "missing";
    return `${pad(entry.scope, 7)}  ${pad(presence, 7)}  ${entry.path}`;
  });
  return `${lines.join("\n")}\n`;
}

export function formatScanPathsJson(report: ScanPathReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}
