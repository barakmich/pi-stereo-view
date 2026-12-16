# The shipped defaults are compact tools, streaming and text buttons. Most checks exercise the
# original full-card, icon-button display with Pi's own windows under Activity, so they start from that baseline: a saved
# stereoView choice wins, and PI_TRANSCRIPT_TEST_DEFAULTS=1 leaves the shipped defaults untouched. Grouping is off in the
# baseline, matching the compact-tools baseline the checks were built around.
if [ -n "${PI_CODING_AGENT_DIR:-}" ] && [ -z "${PI_TRANSCRIPT_TEST_DEFAULTS:-}" ]; then
  node -e '
    const fs = require("fs"), path = require("path");
    const file = path.join(process.env.PI_CODING_AGENT_DIR, "settings.json");
    let settings = {};
    try { settings = JSON.parse(fs.readFileSync(file, "utf8")); } catch (error) { if (error.code !== "ENOENT") process.exit(0); }
    const saved = settings.stereoView && typeof settings.stereoView === "object" ? settings.stereoView : {};
    const baseline = { side: "left", chatWidth: null, layout: "columns", chatHeight: null, showToolbar: true, showPaneHeaders: true, showTimestamps: true, showCopyButtons: true, showToolDurations: false, showModelUsage: false, compactTools: false, groupTools: false, streamTools: false, streamDelay: 5, buttonStyle: "icons", turns: false, turnClock: false, turnStripe: "off", turnBackground: false, turnSeparator: true, turnClockMix: 10, turnStripeMix: 8, turnBackgroundMix: 5, turnHoverMix: 5, turnHoverColor: "turn", turnHover: false, goTo: "off", piWindows: "inline" };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ ...settings, stereoView: { ...baseline, ...saved } }));
  '
fi