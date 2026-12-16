import type { Theme } from "@earendil-works/pi-coding-agent";
import { expect, test } from "vitest";
import { TranscriptLayout } from "../src/layout.ts";
import { defaults, type Preferences } from "../src/preferences.ts";
import type { TranscriptTimestamps } from "../src/timestamps.ts";

/** A layout with a fake terminal width, without mounting a TUI. */
function layoutAtColumns(columns: number, overrides: Partial<Preferences> = {}): { layout: TranscriptLayout; preferences: Preferences } {
  const preferences: Preferences = { ...defaults, ...overrides };
  const layout = new TranscriptLayout(preferences, () => ({}) as Theme, () => {}, () => {}, {} as TranscriptTimestamps, () => {});
  (layout as unknown as { host: { terminal: { columns: number }; requestRender(): void } }).host =
    { terminal: { columns }, requestRender: () => {} };
  return { layout, preferences };
}

test("width equal gives the columns panes the same width", () => {
  const { layout, preferences } = layoutAtColumns(120);
  expect(layout.equalizeWidth()).toBe("equalized");
  expect(preferences.chatWidth).toBe(59);
});

test("width equal restores a zoomed panel before equalizing", () => {
  const { layout, preferences } = layoutAtColumns(100, { zoom: "chat" });
  expect(layout.equalizeWidth()).toBe("equalized");
  expect(preferences.zoom).toBeNull();
  expect(preferences.chatWidth).toBe(49);
});

test("width equal reports the rows layout, where both panes already span the full width", () => {
  const { layout, preferences } = layoutAtColumns(120, { layout: "rows" });
  expect(layout.equalizeWidth()).toBe("already");
  expect(preferences.chatWidth).toBeNull();
});

test("width equal reports combined history, which shows no split", () => {
  const { layout } = layoutAtColumns(120, { mode: "combined" });
  expect(layout.equalizeWidth()).toBe("no-split");
});