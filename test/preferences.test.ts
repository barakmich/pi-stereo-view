import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { expect, test } from "vitest";
import { defaults, loadPreferences, savePreferences, type Preferences } from "../src/preferences.ts";

const arrangement = {
  side: "right", chatWidth: 73, layout: "rows", chatHeight: 17,
  showToolbar: true, showPaneHeaders: true, autoPaneHeaderRows: 32,
  showTimestamps: false, showCopyButtons: false, showToolDurations: true, showModelUsage: false, compactTools: true, groupTools: false, nestedTree: false, streamTools: true, streamDelay: 8, buttonStyle: "icons",
  turns: true, turnClock: false, turnStripe: "line", turnBackground: true, turnSeparator: true, turnClockMix: 20, turnStripeMix: 50,
  thinkingFold: { foldThreshold: 30, previewLines: 5, streamingBehavior: "auto", completedBehavior: "auto" },
  turnBackgroundMix: 3, turnHoverMix: 40, turnHoverColor: "#3b82f6", turnHover: false, goTo: "button", piWindows: "maximize",
} as const;

const settingsFile = (directory: string): string => path.join(directory, "settings.json");
const writeSection = async (file: string, section: unknown): Promise<void> => writeFile(file, JSON.stringify({ stereoView: section }));
const readSection = async (file: string): Promise<Record<string, unknown>> =>
  (JSON.parse(await readFile(file, "utf8")) as { stereoView?: Record<string, unknown> }).stereoView ?? {};
/** The saved section holds only the keys that differ from the defaults. */
const sparse = (record: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(record).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify((defaults as unknown as Record<string, unknown>)[key])));

test.each(["chat", "activity", null] as const)("ignores legacy temporary state with %s zoom without losing the saved arrangement", async zoom => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    for (const mode of ["split", "combined"]) {
      await writeSection(file, { ...arrangement, mode, zoom });
      expect(await loadPreferences(file)).toEqual({ ...arrangement, mode: "split", zoom: null, conversationTools: [] });
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test.each(["columns", "rows"] as const)("saves the %s arrangement without temporary mode or zoom", async layout => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    const state: Preferences = { ...arrangement, layout, mode: "combined", zoom: "activity", conversationTools: [] };
    await savePreferences(file, state);
    expect(await readSection(file)).toEqual(sparse({ ...arrangement, layout }));
    expect(state).toEqual({ ...arrangement, layout, mode: "combined", zoom: "activity", conversationTools: [] });
    expect(await loadPreferences(file)).toEqual({ ...arrangement, layout, mode: "split", zoom: null, conversationTools: [] });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("retains automatic sizes and accepts settings with no temporary-state keys", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    const { mode: _mode, zoom: _zoom, ...saved } = defaults;
    await writeSection(file, saved);
    expect(await loadPreferences(file)).toEqual(defaults);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("files saved before turn settings get the default turn marks, on", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    const { turns: _turns, turnClock: _clock, turnStripe: _stripe, turnBackground: _background, turnSeparator: _separator, turnClockMix: _clockMix,
      turnStripeMix: _stripeMix, turnBackgroundMix: _backgroundMix, turnHoverMix: _hoverMix, turnHoverColor: _hoverColor, turnHover: _hover, goTo: _goTo, ...older } = arrangement;
    await writeSection(file, older);
    expect(await loadPreferences(file)).toMatchObject({
      turns: true, turnClock: true, turnStripe: "block", turnBackground: false, turnSeparator: true, turnClockMix: 10, turnStripeMix: 20,
      turnBackgroundMix: 8, turnHoverMix: 10, turnHoverColor: "#808080", turnHover: true, goTo: "both",
    });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("files saved before the Pi windows setting open Pi's windows in combined history", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    const { piWindows: _piWindows, ...older } = arrangement;
    await writeSection(file, older);
    expect(await loadPreferences(file)).toMatchObject({ piWindows: "combined" });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test.each([{ piWindows: "fullscreen" }, { piWindows: true }])("rejects an invalid Pi windows setting %o", async invalid => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    await writeSection(file, { ...arrangement, ...invalid });
    await expect(loadPreferences(file)).rejects.toThrow("Invalid pi-stereo-view preferences");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("shows the toolbar and pane headers when no visibility choices have been saved", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    const visible = { showToolbar: true, showPaneHeaders: true, autoPaneHeaderRows: 32 };
    expect(await loadPreferences(file)).toMatchObject(visible);
    await writeSection(file, { side: "left", chatWidth: null });
    expect(await loadPreferences(file)).toMatchObject(visible);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test.each([
  { showToolbar: false, showPaneHeaders: true },
  { showToolbar: true, showPaneHeaders: false },
])("persists independent toolbar and pane header choices %o", async visibility => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    await savePreferences(file, { ...defaults, ...visibility });
    expect(await readSection(file)).toMatchObject(sparse(visibility));
    expect(await loadPreferences(file)).toMatchObject(visibility);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("preserves Auto pane headers when preferences are reopened", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    const { autoPaneHeaderRows: _threshold, ...older } = arrangement;
    await writeSection(file, { ...older, showPaneHeaders: "auto" });
    expect(await loadPreferences(file)).toMatchObject({ showPaneHeaders: "auto", autoPaneHeaderRows: 32 });
    const options = { showToolbar: false, showPaneHeaders: "auto", autoPaneHeaderRows: 16 } as const;
    await savePreferences(file, { ...defaults, ...options });
    expect(await loadPreferences(file)).toMatchObject(options);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("restores a one-row Conversation height with pane headers hidden", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    const compact = { layout: "rows", chatHeight: 1, showPaneHeaders: false } as const;
    await savePreferences(file, { ...defaults, ...compact });
    expect(await loadPreferences(file)).toMatchObject(compact);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test.each([
  { showToolbar: "off" }, { showPaneHeaders: null }, { autoPaneHeaderRows: 0 },
  { autoPaneHeaderRows: 1.5 }, { autoPaneHeaderRows: "16" },
])("rejects an invalid display visibility setting %o", async invalid => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    await writeSection(file, { ...arrangement, ...invalid });
    await expect(loadPreferences(file)).rejects.toThrow("Invalid pi-stereo-view preferences");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("leaves tool durations and model usage off unless chosen", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    expect(await loadPreferences(file)).toMatchObject({ showToolDurations: false, showModelUsage: false });
    await writeSection(file, { side: "right", chatWidth: 73 });
    expect(await loadPreferences(file)).toMatchObject({ side: "right", chatWidth: 73, showToolDurations: false, showModelUsage: false });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test.each([
  { showToolDurations: true, showModelUsage: false },
  { showToolDurations: false, showModelUsage: true },
])("persists independent tool duration and model usage choices %o", async metrics => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    await savePreferences(file, { ...defaults, ...metrics });
    expect(await readSection(file)).toMatchObject(sparse(metrics));
    expect(await loadPreferences(file)).toMatchObject(metrics);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test.each([{ showToolDurations: "on" }, { showModelUsage: null }])("rejects an invalid metric setting %o", async invalid => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    await writeSection(file, { ...arrangement, ...invalid });
    await expect(loadPreferences(file)).rejects.toThrow();
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test.each([{ turns: "on" }, { turnHoverMix: 200 }, { turnHoverColor: "blue" }, { turnHoverColor: "#12345" }, { turnClock: "yes" }, { turnStripe: "rainbow" }, { turnBackground: 1 }, { turnSeparator: "on" }, { turnClockMix: 0 }, { turnStripeMix: 101 }, { turnBackgroundMix: 2.5 }, { turnHover: "yes" }, { goTo: "elsewhere" }])("rejects an invalid turn setting %o", async invalid => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    await writeSection(file, { ...arrangement, ...invalid });
    await expect(loadPreferences(file)).rejects.toThrow("Invalid pi-stereo-view preferences");
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("reads the conversation tools from the saved section and validates them", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    expect((await loadPreferences(file)).conversationTools).toEqual([]);
    await writeSection(file, { conversationTools: ["ask_user_question", "todo"] });
    expect((await loadPreferences(file)).conversationTools).toEqual(["ask_user_question", "todo"]);
    for (const invalid of [{ conversationTools: "ask" }, { conversationTools: [1] }, { conversationTools: null }]) {
      await writeSection(file, invalid);
      await expect(loadPreferences(file)).rejects.toThrow("Invalid pi-stereo-view preferences");
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("saves the conversation tools only while the list is not empty", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    await savePreferences(file, { ...defaults, conversationTools: ["ask_user_question"] });
    expect(await readSection(file)).toEqual({ conversationTools: ["ask_user_question"] });
    await savePreferences(file, { ...defaults });
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({});
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("keeps the rest of a shared settings file while replacing only the stereoView section", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    await writeFile(file, JSON.stringify({ defaultModel: "daystrom/qwen4:35b", stereoView: { side: "right" } }));
    await savePreferences(file, { ...defaults, buttonStyle: "icons" });
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual({ defaultModel: "daystrom/qwen4:35b", stereoView: { buttonStyle: "icons" } });
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("refuses to save over a settings file it cannot parse", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "stereo-preferences-"));
  const file = settingsFile(directory);
  try {
    await writeFile(file, "{ not json");
    await expect(savePreferences(file, { ...defaults, buttonStyle: "icons" })).rejects.toThrow("Could not merge pi-stereo-view settings");
    expect(await readFile(file, "utf8")).toBe("{ not json");
  } finally { await rm(directory, { recursive: true, force: true }); }
});