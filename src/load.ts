import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
  isExtensionProvided,
  isServerDisabled,
  serverHasUnresolved,
  stdioWorkingDirectory,
} from "./check.js";
import {
  configFileScope,
  discoverConfigPaths,
  type LocateOptions,
} from "./discover.js";
import { parseErrorHint } from "./hints.js";
import { configHasServers, parseConfigFile } from "./parse.js";
import { relativeCatalogFile } from "./catalog.js";
import type { ConfigScope, Finding, ParsedServer } from "./types.js";
import { expandServerVariables } from "./vars.js";

export type LoadOptions = {
  root: string;
  files?: string[];
  includeUserConfig?: boolean;
  recursive?: boolean;
} & LocateOptions;

export type LoadedServer = {
  server: ParsedServer;
  file: string;
  relativeFile: string;
  format: string;
  scope: ConfigScope;
  cwd?: string;
  skipReason?: string;
};

export type LoadedProject = {
  root: string;
  files: string[];
  servers: LoadedServer[];
  problems: Finding[];
};

/** Discover and parse MCP servers the same way `check` does, without probing. */
export function loadConfiguredServers(options: LoadOptions): LoadedProject {
  const root = resolve(options.root);
  const problems: Finding[] = [];
  if (!existsSync(root)) {
    return {
      root,
      files: [],
      servers: [],
      problems: [
        {
          severity: "fail",
          code: "ROOT_NOT_FOUND",
          message: `Scan root does not exist: ${root}`,
          file: root,
        },
      ],
    };
  }

  const paths =
    options.files && options.files.length > 0
      ? options.files.map((file) => resolve(root, file))
      : discoverConfigPaths(root, {
          includeUserConfig: options.includeUserConfig,
          recursive: options.recursive,
          platform: options.platform,
          home: options.home,
          env: options.env,
        });

  const servers: LoadedServer[] = [];
  const files: string[] = [];

  for (const path of paths) {
    files.push(path);
    const scope = configFileScope(path, {
      platform: options.platform,
      home: options.home,
      env: options.env,
    });
    if (!existsSync(path)) {
      problems.push({
        severity: "fail",
        code: "FILE_NOT_FOUND",
        message: `Config file not found: ${path}`,
        file: path,
      });
      continue;
    }
    let parsed;
    try {
      parsed = parseConfigFile(path, {
        root,
        platform: options.platform,
        env: options.env,
      });
    } catch (err) {
      const parseMessage = err instanceof Error ? err.message : String(err);
      problems.push({
        severity: "fail",
        code: "PARSE_ERROR",
        message: parseMessage,
        hint: parseErrorHint(path, parseMessage),
        file: path,
      });
      continue;
    }

    if (configHasServers(parsed.format)) {
      parsed = {
        ...parsed,
        servers: parsed.servers.map((server) => expandServerVariables(server, { root })),
      };
    }

    if (
      parsed.format === "none" ||
      parsed.format === "unknown" ||
      parsed.format === "invalid"
    ) {
      continue;
    }

    for (const server of parsed.servers) {
      const loaded: LoadedServer = {
        server,
        file: path,
        relativeFile: relativeCatalogFile(root, path),
        format: parsed.format,
        scope,
        cwd: stdioWorkingDirectory(
          server,
          { path, format: parsed.format },
          {
            cwd: root,
            platform: options.platform,
            home: options.home,
            env: options.env,
          },
        ),
      };
      if (isServerDisabled(server) || isExtensionProvided(server)) {
        loaded.skipReason = "disabled or extension-provided";
      } else if (serverHasUnresolved(server)) {
        loaded.skipReason = "unresolved config variable";
      }
      servers.push(loaded);
    }
  }

  return { root, files, servers, problems };
}
