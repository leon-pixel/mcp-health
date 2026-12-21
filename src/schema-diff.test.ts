import { describe, expect, it } from "vitest";
import { diffInputSchema } from "./schema-diff.js";

const base = {
  type: "object",
  properties: {
    path: { type: "string" },
    limit: { type: "number" },
  },
  required: ["path"],
};

describe("diffInputSchema", () => {
  it("treats a new optional parameter as non-breaking", () => {
    const changes = diffInputSchema(base, {
      ...base,
      properties: { ...base.properties, verbose: { type: "boolean" } },
    });
    expect(changes).toEqual([
      expect.objectContaining({ kind: "non-breaking", code: "PARAM_OPTIONAL_ADDED", param: "verbose" }),
    ]);
  });

  it("treats removed, renamed, newly required, and incompatible type changes as breaking", () => {
    const removed = diffInputSchema(base, {
      type: "object",
      properties: { path: { type: "string" } },
      required: ["path"],
    });
    expect(removed.some((item) => item.code === "PARAM_REMOVED" && item.kind === "breaking")).toBe(
      true,
    );

    const renamed = diffInputSchema(base, {
      type: "object",
      properties: {
        file: { type: "string" },
        limit: { type: "number" },
      },
      required: ["file"],
    });
    expect(renamed.some((item) => item.code === "PARAM_RENAMED" && item.kind === "breaking")).toBe(
      true,
    );

    const required = diffInputSchema(base, {
      ...base,
      required: ["path", "limit"],
    });
    expect(required.some((item) => item.code === "PARAM_NOW_REQUIRED" && item.kind === "breaking")).toBe(
      true,
    );

    const typed = diffInputSchema(base, {
      ...base,
      properties: { path: { type: "number" }, limit: { type: "number" } },
    });
    expect(typed.some((item) => item.code === "PARAM_TYPE_CHANGED" && item.kind === "breaking")).toBe(
      true,
    );

    const addedRequired = diffInputSchema(base, {
      type: "object",
      properties: { ...base.properties, token: { type: "string" } },
      required: ["path", "token"],
    });
    expect(
      addedRequired.some((item) => item.code === "PARAM_REQUIRED_ADDED" && item.kind === "breaking"),
    ).toBe(true);
  });

  it("treats a required parameter becoming optional as non-breaking", () => {
    const changes = diffInputSchema(base, { ...base, required: [] });
    expect(changes.some((item) => item.code === "PARAM_NOW_OPTIONAL" && item.kind === "non-breaking")).toBe(
      true,
    );
  });
});
