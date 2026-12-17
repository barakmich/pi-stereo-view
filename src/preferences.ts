import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

const THINKING_BEHAVIORS = ["auto", "preview", "collapse", "full"] as const;
type ThinkingBehavior = typeof THINKING_BEHAVIORS[number];

/** What a folded thinking block shows: a live tail preview, the label only, or the full text. */
export interface ThinkingFold {
  /** Thinking at or under this many lines renders in full; longer thinking folds into a card. */
  foldThreshold: number;
  /** Lines of a thinking block's tail the card shows while previewing. */
  previewLines: number;
  /** What a streaming block shows; auto previews the live tail. */
  streamingBehavior: ThinkingBehavior;
  /** What a completed block shows; auto collapses to the label. */
  completedBehavior: ThinkingBehavior;
}

/** Display state; mode and zoom are session-only, while arrangement and display choices are saved. */
export interface Preferences {
  mode: "split" | "combined";
  /** Left means first: left in columns, top in rows. */
  side: "left" | "right";
  /** Null reserves 20% of the column layout; a number is a manual width. */
  chatWidth: number | null;
  layout: "columns" | "rows";
  /** Null grows to half the history area; a number is a manual maximum. */
  chatHeight: number | null;
  zoom: "activity" | "chat" | null;
  showTimestamps: boolean;
  showCopyButtons: boolean;
  showToolbar: boolean;
  /** Explicit visibility stays boolean on disk; Auto is resolved by the layout each frame. */
  showPaneHeaders: boolean | "auto";
  /** Minimum history rows, excluding the toolbar and dock, needed to show headers in Auto. */
  autoPaneHeaderRows: number;
  /** Annotate individual finished tools with their recorded execution duration. */
  showToolDurations: boolean;
  /** Annotate model responses and tool calls with the usage Pi recorded. */
  showModelUsage: boolean;
  /** Show each finished Activity call as a one-line row that opens its full card. */
  compactTools: boolean;
  /** Merge adjacent Activity calls of one tool in one state under a counted header. */
  groupTools: boolean;
  /** Show the calls a tool made, such as Codemode's, as a tree instead of the parent's native output panel. */
  nestedTree: boolean;
  /** Show the latest tool calls in full while Compact or Group would hide them, then collapse them. */
  streamTools: boolean;
  /** Seconds a finished streamed call stays in full before it collapses. */
  streamDelay: number;
  buttonStyle: "icons" | "text";
  /*
   * Turn marks: every block of a turn, a user or custom message and the work that follows it, gets the same color in
   * both panels. Each mark is chosen independently and applies only while `turns` is on.
   */
  /** Turn colors, hover highlighting and Go to as a whole; the settings below keep their values while it is off. */
  turns: boolean;
  /** Color the background of each block's clock. */
  turnClock: boolean;
  /** A one-column colored cell or line on the left of every block. */
  turnStripe: TurnStripe;
  /** Tint the default background of every block. */
  turnBackground: boolean;
  /** A colored rule above the first block of each turn. */
  turnSeparator: boolean;
  /** Percent of the turn hue mixed into the terminal background behind clocks, in stripes and lines, in blocks and under the pointer. */
  turnClockMix: number;
  turnStripeMix: number;
  turnBackgroundMix: number;
  turnHoverMix: number;
  /** The hover layer's color: `turn` for each turn's own hue, or one `#rrggbb` color for every turn. */
  turnHoverColor: string;
  /** Highlight the turn under the pointer in both panels, where the terminal reports pointer motion. */
  turnHover: boolean;
  /** How a block opens the same point of history in the other panel. */
  goTo: GoTo;
  /** How Pi's own windows, such as the session tree, open while the panels are side by side. */
  piWindows: PiWindows;
  /** Tool names whose cards belong in the Conversation pane rather than Activity, such as ask_user_question. */
  conversationTools: string[];
  /** How combined mode folds long thinking blocks into fixed-height cards. */
  thinkingFold: ThinkingFold;
}

export type TurnStripe = "off" | "block" | "line";
/** Settings that change how turns are marked; each applies at once without other effects. */
export type TurnMarkSetting = "turns" | "turnClock" | "turnStripe" | "turnBackground" | "turnSeparator" | "turnClockMix" | "turnStripeMix" |
  "turnBackgroundMix" | "turnHoverMix" | "turnHoverColor";
export type GoTo = "clock" | "button" | "both" | "off";
export const TURN_STRIPES: readonly TurnStripe[] = ["off", "block", "line"];
export const GO_TO: readonly GoTo[] = ["clock", "button", "both", "off"];
/**
 * `combined` shows Pi's single history with the window at full width, `maximize` gives Activity the whole screen,
 * `inline` keeps the window under Activity like extension dialogs.
 */
export type PiWindows = "combined" | "maximize" | "inline";
export const PI_WINDOWS: readonly PiWindows[] = ["combined", "maximize", "inline"];

export const defaults: Preferences = {
  mode: "split", side: "left", chatWidth: null, layout: "columns", chatHeight: null, zoom: null,
  showTimestamps: true, showCopyButtons: true, showToolDurations: false, showModelUsage: false,
  showToolbar: true, showPaneHeaders: true, autoPaneHeaderRows: 32,
  compactTools: true, groupTools: true, nestedTree: true, streamTools: true, streamDelay: 5, buttonStyle: "text",
  // Strengths chosen on dark and light terminals; one gray hover reads as "this turn" without competing with turn hues.
  turns: true, turnClock: true, turnStripe: "block", turnBackground: false, turnSeparator: true,
  turnClockMix: 10, turnStripeMix: 20, turnBackgroundMix: 8, turnHoverMix: 10, turnHoverColor: "#808080", turnHover: true, goTo: "both", piWindows: "combined",
  conversationTools: [],
  thinkingFold: { foldThreshold: 15, previewLines: 5, streamingBehavior: "auto", completedBehavior: "auto" },
};

/** One-color hover choices offered in settings besides each turn's own hue; any `#rrggbb` can be typed in. */
export const HOVER_COLORS: readonly string[] = ["#808080", "#3b82f6", "#14b8a6", "#22c55e", "#eab308", "#f97316", "#ef4444", "#a855f7"];
const validHoverColor = (value: unknown): value is string => value === "turn" || (typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value));

/** Mix choices offered in settings, in percent; saved files may hold any whole percent from 1 to 100. */
export const TURN_MIXES: readonly number[] = [2, 5, 8, 10, 15, 20, 30, 50, 75, 100];
const validMix = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 100;

/** Whether a value can be saved as the Auto pane header threshold. */
export const validAutoPaneHeaderRows = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

/** Read display preferences, retaining the first version's saved arrangement. */
export async function loadPreferences(file: string): Promise<Preferences> {
  let value: unknown;
  try {
    value = JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { ...defaults };
    throw error;
  }
  if (!value || typeof value !== "object") throw new Error("Invalid pi-stereo-view preferences");
  const settings = value as Record<string, unknown>;
  const section = settings.stereoView;
  if (section !== undefined && (section === null || typeof section !== "object" || Array.isArray(section)))
    throw new Error("Invalid pi-stereo-view preferences");
  const record = (section ?? {}) as Record<string, unknown>;
  // A sparse section omits every key at its default, so each missing key reads back as the default.
  const side = record.side === undefined ? defaults.side : record.side;
  const chatWidth = record.chatWidth === undefined ? defaults.chatWidth : record.chatWidth;
  // The first version only had columns; keep that saved arrangement.
  const layout = record.layout === undefined ? "columns" : record.layout;
  const chatHeight = record.chatHeight === undefined ? defaults.chatHeight : record.chatHeight;
  const showTimestamps = record.showTimestamps === undefined ? defaults.showTimestamps : record.showTimestamps;
  const showCopyButtons = record.showCopyButtons === undefined ? defaults.showCopyButtons : record.showCopyButtons;
  const showToolbar = record.showToolbar === undefined ? defaults.showToolbar : record.showToolbar;
  const showPaneHeaders = record.showPaneHeaders === undefined ? defaults.showPaneHeaders : record.showPaneHeaders;
  const autoPaneHeaderRows = record.autoPaneHeaderRows === undefined ? defaults.autoPaneHeaderRows : record.autoPaneHeaderRows;
  const showToolDurations = record.showToolDurations === undefined ? defaults.showToolDurations : record.showToolDurations;
  const showModelUsage = record.showModelUsage === undefined ? defaults.showModelUsage : record.showModelUsage;
  const compactTools = record.compactTools === undefined ? defaults.compactTools : record.compactTools;
  const groupTools = record.groupTools === undefined ? defaults.groupTools : record.groupTools;
  const nestedTree = record.nestedTree === undefined ? defaults.nestedTree : record.nestedTree;
  const streamTools = record.streamTools === undefined ? defaults.streamTools : record.streamTools;
  const streamDelay = record.streamDelay === undefined ? defaults.streamDelay : record.streamDelay;
  const buttonStyle = record.buttonStyle === undefined ? defaults.buttonStyle : record.buttonStyle;
  const turns = record.turns === undefined ? defaults.turns : record.turns;
  const turnClock = record.turnClock === undefined ? defaults.turnClock : record.turnClock;
  const turnStripe = record.turnStripe === undefined ? defaults.turnStripe : record.turnStripe;
  const turnBackground = record.turnBackground === undefined ? defaults.turnBackground : record.turnBackground;
  const turnSeparator = record.turnSeparator === undefined ? defaults.turnSeparator : record.turnSeparator;
  const turnClockMix = record.turnClockMix === undefined ? defaults.turnClockMix : record.turnClockMix;
  const turnStripeMix = record.turnStripeMix === undefined ? defaults.turnStripeMix : record.turnStripeMix;
  const turnBackgroundMix = record.turnBackgroundMix === undefined ? defaults.turnBackgroundMix : record.turnBackgroundMix;
  const turnHoverMix = record.turnHoverMix === undefined ? defaults.turnHoverMix : record.turnHoverMix;
  const turnHoverColor = record.turnHoverColor === undefined ? defaults.turnHoverColor : record.turnHoverColor;
  const turnHover = record.turnHover === undefined ? defaults.turnHover : record.turnHover;
  const goTo = record.goTo === undefined ? defaults.goTo : record.goTo;
  const piWindows = record.piWindows === undefined ? defaults.piWindows : record.piWindows;
  const conversationTools = record.conversationTools === undefined ? defaults.conversationTools : record.conversationTools;
  const foldRecord = (record.thinkingFold ?? {}) as Record<string, unknown>;
  const thinkingFold: ThinkingFold = {
    foldThreshold: foldRecord.foldThreshold === undefined ? defaults.thinkingFold.foldThreshold : foldRecord.foldThreshold as number,
    previewLines: foldRecord.previewLines === undefined ? defaults.thinkingFold.previewLines : foldRecord.previewLines as number,
    streamingBehavior: foldRecord.streamingBehavior === undefined ? defaults.thinkingFold.streamingBehavior : foldRecord.streamingBehavior as ThinkingBehavior,
    completedBehavior: foldRecord.completedBehavior === undefined ? defaults.thinkingFold.completedBehavior : foldRecord.completedBehavior as ThinkingBehavior,
  };
  if ((side !== "left" && side !== "right") ||
      (chatWidth !== null && (typeof chatWidth !== "number" || !Number.isInteger(chatWidth) ||
        chatWidth < 24 || chatWidth > 240)) ||
      (layout !== "columns" && layout !== "rows") ||
      (chatHeight !== null && (typeof chatHeight !== "number" || !Number.isInteger(chatHeight) || chatHeight < 1 || chatHeight > 240)) ||
      typeof showTimestamps !== "boolean" || typeof showCopyButtons !== "boolean" || typeof compactTools !== "boolean" ||
      typeof showToolDurations !== "boolean" || typeof showModelUsage !== "boolean" ||
      typeof showToolbar !== "boolean" || (typeof showPaneHeaders !== "boolean" && showPaneHeaders !== "auto") ||
      !validAutoPaneHeaderRows(autoPaneHeaderRows) || typeof groupTools !== "boolean" || typeof nestedTree !== "boolean" ||
      typeof streamTools !== "boolean" || typeof streamDelay !== "number" || !Number.isInteger(streamDelay) || streamDelay < 1 || streamDelay > 300 ||
      (buttonStyle !== "icons" && buttonStyle !== "text") || typeof turns !== "boolean" || typeof turnClock !== "boolean" ||
      !TURN_STRIPES.includes(turnStripe as TurnStripe) || typeof turnBackground !== "boolean" || typeof turnSeparator !== "boolean" ||
      !validMix(turnClockMix) || !validMix(turnStripeMix) || !validMix(turnBackgroundMix) || !validMix(turnHoverMix) || !validHoverColor(turnHoverColor) ||
      typeof turnHover !== "boolean" || !GO_TO.includes(goTo as GoTo) || !PI_WINDOWS.includes(piWindows as PiWindows) ||
      !Array.isArray(conversationTools) || conversationTools.some(tool => typeof tool !== "string") ||
      !Number.isInteger(thinkingFold.foldThreshold) || thinkingFold.foldThreshold < 1 || thinkingFold.foldThreshold > 240 ||
      !Number.isInteger(thinkingFold.previewLines) || thinkingFold.previewLines < 1 || thinkingFold.previewLines > 240 ||
      !THINKING_BEHAVIORS.includes(thinkingFold.streamingBehavior) || !THINKING_BEHAVIORS.includes(thinkingFold.completedBehavior)) {
    throw new Error("Invalid pi-stereo-view preferences");
  }
  // A section may contain mode/zoom. Every session starts with both panels visible.
  return { mode: "split", side, chatWidth, layout, chatHeight, zoom: null, showTimestamps, showCopyButtons, showToolDurations, showModelUsage, showToolbar, showPaneHeaders, autoPaneHeaderRows, compactTools, groupTools, nestedTree, streamTools, streamDelay, buttonStyle,
    turns, turnClock, turnStripe: turnStripe as TurnStripe, turnBackground, turnSeparator, turnClockMix, turnStripeMix, turnBackgroundMix, turnHoverMix,
    turnHoverColor: turnHoverColor.toLowerCase(), turnHover, goTo: goTo as GoTo, piWindows: piWindows as PiWindows, conversationTools: conversationTools as string[],
    thinkingFold };
}

/** Save the non-default display settings under the file's stereoView key, atomically keeping every other key of a shared settings file. */
export async function savePreferences(file: string, preferences: Preferences): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const { side, chatWidth, layout, chatHeight, showTimestamps, showCopyButtons, showToolDurations, showModelUsage, showToolbar, showPaneHeaders, autoPaneHeaderRows, compactTools, groupTools, nestedTree, streamTools, streamDelay, buttonStyle,
    turns, turnClock, turnStripe, turnBackground, turnSeparator, turnClockMix, turnStripeMix, turnBackgroundMix, turnHoverMix, turnHoverColor, turnHover, goTo, piWindows, conversationTools, thinkingFold } = preferences;
  const full = { side, chatWidth, layout, chatHeight, showTimestamps, showCopyButtons, showToolDurations, showModelUsage, showToolbar, showPaneHeaders, autoPaneHeaderRows, compactTools, groupTools, nestedTree, streamTools, streamDelay, buttonStyle,
    turns, turnClock, turnStripe, turnBackground, turnSeparator, turnClockMix, turnStripeMix, turnBackgroundMix, turnHoverMix, turnHoverColor, turnHover, goTo, piWindows, conversationTools, thinkingFold };
  // A missing key reads back as its default, so only the keys that differ are stored.
  const saved = Object.fromEntries(Object.entries(full)
    .filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(defaults[key as keyof Preferences])));
  let settings: Record<string, unknown> = {};
  try {
    settings = JSON.parse(await readFile(file, "utf8")) as Record<string, unknown>;
    if (!settings || typeof settings !== "object" || Array.isArray(settings)) throw new Error("not an object");
  } catch (error) {
    // A settings file this process cannot parse must not be replaced by a save.
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Could not merge pi-stereo-view settings: " + String(error));
  }
  if (Object.keys(saved).length === 0) delete settings.stereoView;
  else settings.stereoView = saved;
  const temporary = file + "." + randomUUID() + ".tmp";
  try {
    await writeFile(temporary, JSON.stringify(settings, null, 2) + "\n");
    await rename(temporary, file);
  } finally {
    await rm(temporary, { force: true });
  }
}
