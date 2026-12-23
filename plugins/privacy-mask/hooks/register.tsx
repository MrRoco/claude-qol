import { update } from "claude-code";
import type {
  EngineInterface,
  PluginOptions,
  Register,
  RenderElement,
  RenderInput,
} from "claude-code";

import { holdText } from "./hold";
import { BAR, createMasker, isSecretValue } from "./patterns";
import type { Masker } from "./patterns";
import type { ModeLabel } from "../types";

type Engine = EngineInterface;

const COMMAND = "mask";
const COMMAND_DESCRIPTION =
  "Switch on-screen masking of personal details and secrets";
const MODE_LABEL: ModeLabel = "masked";

const TEXT_ON =
  "Masking is on. Rows printed before now may still show unmasked. Before you record, also turn on Reduce motion in /config: without it an answer can flash by unmasked.";
const TEXT_OFF = "Masking is off.";
const COMMAND_HINT = "[on|off]";
const TEXT_USAGE = "Usage: /mask, /mask on or /mask off.";
const TEXT_FAILED = "Could not switch masking.";
// Drawn in place of a row whose masking failed: never the row itself.
const PLACEHOLDER = "█ masked content could not be drawn";

// Deeper than any tool input or result seen; past it the row is not trusted
// to be masked, so it fails closed.
const MAX_DEPTH = 32;
// Image data in a Read result: masking it hides nothing and could break it.
const SKIPPED_KEYS = new Set(["base64"]);

const IS_ON = { plugin: "privacy-mask", key: "isOn" } as const;

// The last switch value this module read or wrote. A `.catch` handler uses it
// to decide: only a known `false` lets the engine's own drawing through.
// `null` (not read yet) fails closed like `true`.
let lastKnownOn: boolean | null = null;
// The value `/mask` last wrote. `$.state` keeps the switch over a reload; this
// keeps it if the host ever drops session state at `/clear` (the process, and
// so this module, goes on there). Never set from a read.
let toggledOn: boolean | null = null;

/** The switch: the stored value, else what `/mask` last set, else off. */
const effectiveOn = (stored: boolean | undefined): boolean =>
  stored === undefined ? toggledOn === true : stored;

const readNames = (options: PluginOptions | undefined): unknown[] => {
  const value = options?.names;

  return Array.isArray(value) ? value : [];
};

/**
 * Masks every string in a plain value, keeping its shape and other values.
 * A string under a field named like a secret (`password`, `api_key`) is
 * replaced whole, as no pattern may match its value.
 */
const maskValue = (
  value: unknown,
  maskText: Masker,
  depth = 0,
  key = "",
): unknown => {
  if (typeof value === "string") {
    return isSecretValue(key, value) ? BAR : maskText(value);
  }

  if (value === null || typeof value !== "object") {
    return value;
  }

  if (depth >= MAX_DEPTH) {
    throw new Error("value too deep to mask");
  }

  if (Array.isArray(value)) {
    return value.map((item) => maskValue(item, maskText, depth + 1));
  }

  const result: Record<string, unknown> = {};

  for (const [key, item] of Object.entries(value)) {
    result[key] = SKIPPED_KEYS.has(key)
      ? item
      : maskValue(item, maskText, depth + 1, key);
  }

  return result;
};

const readIsOn = async ($: Engine): Promise<boolean> => {
  // Read through `$.state.get`, so a toggle redraws every hooked row.
  const { value } = await $.state.get(IS_ON);
  const isOn = effectiveOn(value);
  lastKnownOn = isOn;

  return isOn;
};

/** What `/mask <args>` sets the switch to; null when it asks for neither. */
const wantedOn = (args: string, isOn: boolean): boolean | null => {
  switch (args.trim().toLowerCase()) {
    case "":
      return !isOn;
    case "on":
      return true;
    case "off":
      return false;
    default:
      return null;
  }
};

/** A failed call's error, as text: what the engine draws for such a row. */
const errorText = (output: unknown, maskText: Masker): string => {
  const masked = maskValue(output, maskText);

  return typeof masked === "string"
    ? masked
    : (JSON.stringify(masked, null, 2) ?? "");
};

// The input fields that say what a call was about, the first found is shown.
const SUBJECT_FIELDS = [
  "command",
  "file_path",
  "path",
  "pattern",
  "url",
  "query",
  "description",
] as const;
const MAX_SUBJECT = 200;

/** `Bash(ls -la)`, masked: the head of a row the mod draws itself. */
const callTitle = (tool: string, input: unknown, maskText: Masker): string => {
  const masked = maskValue(input, maskText);
  const fields: Record<string, unknown> =
    masked !== null && typeof masked === "object" ? { ...masked } : {};
  const subject = SUBJECT_FIELDS.map((field) => fields[field]).find(
    (value) => typeof value === "string" && value !== "",
  );

  if (typeof subject !== "string") {
    return tool;
  }

  // Cut after masking: half a secret would no longer look like one.
  const short =
    subject.length > MAX_SUBJECT
      ? `${subject.slice(0, MAX_SUBJECT)}…`
      : subject;

  return `${tool}(${short})`;
};

/** The fail-closed drawing: a dim line, never the row's own content. */
const placeholder = ($: Engine, e: RenderInput): RenderElement => {
  const { Text } = $.ui.resolve(e);

  return <Text dimColor>{PLACEHOLDER}</Text>;
};

export const register: Register = (on, options) => {
  // Compiled once per load; a change to the names list reloads the module.
  const maskText = createMasker(readNames(options));
  // The calls in groups unfolded here. Their rows show the result as well;
  // any other call has a ToolResult row for it.
  const groupedCalls = new Set<string>();

  // Fires at the session's start and at every reload: it only registers the
  // command, never touches the switch.
  on("session.start", async ($, e, next) => {
    try {
      await $.command.register({
        name: COMMAND,
        description: COMMAND_DESCRIPTION,
        argumentHint: COMMAND_HINT,
      });
    } catch {
      // The command is missing this session; masking hooks still work.
    }

    return next(e);
  });

  on("command.run", { command: COMMAND }, async ($, e) => {
    let isKnown = true;
    const isOn = await update($, IS_ON, (value) => {
      const current = effectiveOn(value);
      const wanted = wantedOn(e.args, current);
      isKnown = wanted !== null;

      return wanted ?? current;
    });
    toggledOn = isOn;
    lastKnownOn = isOn;

    if (!isKnown) {
      return {
        text: `${TEXT_USAGE} Masking is ${isOn ? "on" : "off"}.`,
        isTextDisplayOnly: true as const,
      };
    }

    // For the person alone: the model never reads this reply.
    return {
      text: isOn ? TEXT_ON : TEXT_OFF,
      isTextDisplayOnly: true as const,
    };
  }).catch(() => ({ text: TEXT_FAILED, isTextDisplayOnly: true as const }));

  // The terminal previews an answer's text as it streams, before the row that
  // the AssistantMessage hook masks, and no hook can mask that preview. While
  // on, each block is held until it is whole, so the preview has next to no
  // time; only the person's Reduce motion setting takes it away. Claude and
  // the transcript keep the real text.
  on("turn.step", async function* ($, e, next) {
    try {
      await readIsOn($);
    } catch {
      // Unknown: held, unless the last known value was off.
    }

    const stream = next(e);
    yield* holdText(stream, () => lastKnownOn !== false);

    return await stream.result;
  });

  // Each masking hook: off, the row goes on untouched; on, its text props are
  // masked before the engine draws them. A failure while on (or unknown)
  // draws the placeholder, never the row.
  on("ui.render", { component: "UserMessage" }, async ($, e, next) =>
    (await readIsOn($))
      ? next({ ...e, props: { ...e.props, text: maskText(e.props.text) } })
      : next(e),
  ).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  on("ui.render", { component: "AssistantMessage" }, async ($, e, next) =>
    (await readIsOn($))
      ? next({ ...e, props: { ...e.props, text: maskText(e.props.text) } })
      : next(e),
  ).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  // A fenced block is drawn from the stream first, and the finished row starts
  // from that drawing.
  on("ui.render", { component: "CodeBlock" }, async ($, e, next) =>
    (await readIsOn($))
      ? next({ ...e, props: { ...e.props, source: maskText(e.props.source) } })
      : next(e),
  ).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  on("ui.render", { component: "StatusLine" }, async ($, e, next) =>
    (await readIsOn($)) && e.props.text !== null
      ? next({ ...e, props: { ...e.props, text: maskText(e.props.text) } })
      : next(e),
  ).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  // Input and output keep their shape: only string values change.
  on("ui.render", { component: "ToolUse" }, async ($, e, next) => {
    if (!(await readIsOn($))) {
      return next(e);
    }

    // The engine draws a failed call's error from its own copy, whatever the
    // props say, so this row is the mod's own.
    if (e.props.isErrored) {
      const { Box, Text } = $.ui.resolve(e);

      return (
        <Box flexDirection="column">
          <Text>{callTitle(e.props.tool, e.props.input, maskText)}</Text>
          {groupedCalls.has(e.props.tool_use_id) ? (
            <Text color="error">{errorText(e.props.output, maskText)}</Text>
          ) : null}
        </Box>
      );
    }

    const props = { ...e.props, input: maskValue(e.props.input, maskText) };

    if (e.props.output !== undefined) {
      props.output = maskValue(e.props.output, maskText);
    }

    return next({ ...e, props });
  }).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  // The tool's output schema is kept: only string values change, so Bash's
  // `{ stdout, stderr, interrupted, ... }` stays that record. For a failed
  // call the engine draws the error text whatever the props say, so the row is
  // drawn here instead.
  on("ui.render", { component: "ToolResult" }, async ($, e, next) => {
    if (!(await readIsOn($))) {
      return next(e);
    }

    if (e.props.isErrored) {
      const { Text } = $.ui.resolve(e);

      return <Text color="error">{errorText(e.props.output, maskText)}</Text>;
    }

    return next({
      ...e,
      props: { ...e.props, output: maskValue(e.props.output, maskText) },
    });
  }).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  // A folded group's count line can't be rewritten, so the group unfolds and
  // each call draws as a ToolUse row, which the hook above masks.
  on("ui.render", { component: "ToolGroup" }, async ($, e, next) => {
    if (!(await readIsOn($))) {
      return next(e);
    }

    for (const { tool_use_id: id } of e.props.calls) {
      if (id !== undefined) {
        groupedCalls.add(id);
      }
    }

    return next({ ...e, props: { ...e.props, isExpanded: true } });
  }).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  on("ui.render", { component: "CommandOutput" }, async ($, e, next) =>
    (await readIsOn($))
      ? next({ ...e, props: { ...e.props, text: maskText(e.props.text) } })
      : next(e),
  ).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  on("ui.render", { component: "InfoNotice" }, async ($, e, next) =>
    (await readIsOn($))
      ? next({ ...e, props: { ...e.props, text: maskText(e.props.text) } })
      : next(e),
  ).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  on("ui.render", { component: "AgentRow" }, async ($, e, next) => {
    if (!(await readIsOn($))) {
      return next(e);
    }

    const props = { ...e.props, label: maskText(e.props.label) };

    if (typeof e.props.body === "string") {
      props.body = maskText(e.props.body);
    }

    return next({ ...e, props });
  }).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  on("ui.render", { component: "Spinner" }, async ($, e, next) =>
    (await readIsOn($))
      ? next({
          ...e,
          props: {
            ...e.props,
            word: maskText(e.props.word),
            message:
              e.props.message === null ? null : maskText(e.props.message),
          },
        })
      : next(e),
  ).catch(($, e, next) =>
    lastKnownOn === false ? next(e) : placeholder($, e),
  );

  // The footer label, so the person sees masking is on before recording.
  // Not a masking hook: a failure here leaves the footer as the engine draws it.
  on("ui.render", { component: "SessionMode" }, async ($, e, next) => {
    if (!(await readIsOn($)) || e.props.modes.includes(MODE_LABEL)) {
      return next(e);
    }

    return next({
      ...e,
      props: { ...e.props, modes: [...e.props.modes, MODE_LABEL] },
    });
  }).catch(($, e, next) => next(e));
};
