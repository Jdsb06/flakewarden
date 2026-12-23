import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formatDuration } from "../src/report/duration.ts";

describe("formatDuration", () => {
  it("formats hours and minutes", () => {
    const start = "2024-01-01T22:00:00Z";
    const finish = "2024-01-02T04:30:00Z";
    assert.strictEqual(formatDuration(start, finish), "6h 30m");
  });

  it("formats only minutes when under an hour", () => {
    const start = "2024-01-01T10:00:00Z";
    const finish = "2024-01-01T10:45:00Z";
    assert.strictEqual(formatDuration(start, finish), "45m");
  });

  it("returns 0m for invalid start", () => {
    assert.strictEqual(formatDuration("invalid", "2024-01-01T10:00:00Z"), "0m");
  });

  it("returns 0m when finish before start", () => {
    assert.strictEqual(
      formatDuration("2024-01-01T10:00:00Z", "2024-01-01T09:00:00Z"),
      "0m"
    );
  });
});
