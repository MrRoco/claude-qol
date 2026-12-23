// The state contract of the project-badge mod: the badge drawn by the prompt.
// The running mod's memory holds a copy, as /clear wipes this one, and the
// context block for Claude.

/** e.g. "DDEV · MODX 3.0 · PHP 8.2"; null when nothing was recognised. */
export type Badge = string | null;

declare module "claude-code" {
  interface PluginState {
    // Each key spelled out: `claude plugin validate` reads the names here.
    "project-badge": {
      badge: Badge;
    };
  }
}
