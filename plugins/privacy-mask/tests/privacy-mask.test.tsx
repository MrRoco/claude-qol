// UI and command tests of privacy-mask. All personal details here are made up.
import { expect, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";
import type {
  On,
  RenderComponent,
  RenderPropsOf,
  TurnStepChunk,
  TurnStepResult,
} from "claude-code";

const SURFACES = ["terminal", "desktop"] as const;
type Surface = (typeof SURFACES)[number];

const BAR = "██████";
const NAMES = ["Piet Jansen"];
const OPTIONS = { options: { names: NAMES } };
const SAMPLE = "Piet Jansen, piet@example.nl, 06-12345678";
const MASKED = `${BAR}, ${BAR}, ${BAR}`;
const PLACEHOLDER = "█ masked content could not be drawn";

const MASK = {
  command: "mask",
  args: "",
  origin: { kind: "composer" },
  presentation: { isFullscreen: false, columns: 120 },
} as const;

const BASH_OUTPUT = {
  stdout: `found ${SAMPLE}`,
  stderr: "API_KEY=abc123",
  interrupted: false,
};

/** The props each hooked component is drawn with: a sample in every text. */
const PROPS = {
  UserMessage: { text: SAMPLE, origin: { kind: "composer" }, isExpanded: true },
  AssistantMessage: { text: SAMPLE, isFirstOfReply: true },
  ToolUse: {
    tool_use_id: "toolu_1",
    tool: "Bash",
    input: { command: `grep "${SAMPLE}" crm.csv`, timeout: 1000 },
    isRunning: false,
    isErrored: false,
    isInterrupted: false,
    output: BASH_OUTPUT,
  },
  ToolResult: {
    tool_use_id: "toolu_1",
    tool: "Bash",
    output: BASH_OUTPUT,
    isErrored: false,
  },
  ToolGroup: {
    calls: [
      {
        tool: "Read",
        input: { file_path: "/work/a.txt" },
        isRunning: false,
        isErrored: false,
        isInterrupted: false,
      },
    ],
    isActive: false,
    isExpanded: false,
  },
  CommandOutput: { command: "notes", args: "", text: SAMPLE, isErrored: false },
  InfoNotice: { text: SAMPLE, command: null },
  AgentRow: {
    id: "agent_1",
    description: "Look up a customer",
    type: "general-purpose",
    status: "running",
    kind: "local_agent",
    taskStatus: "running",
    label: SAMPLE,
    startTime: 0,
    cwd: "/work",
    tokenCount: 0,
    tokenSamples: [],
    hasRow: true,
    rowIds: ["agent_1"],
    isHidden: false,
    body: SAMPLE,
  },
  Spinner: { word: "Working", message: SAMPLE, suffix: "…", mode: "tool-use" },
} satisfies { [C in RenderComponent]?: RenderPropsOf[C] };

type Hooked = keyof typeof PROPS;

/** What a masked drawing of each component must hand the engine. */
const EXPECTED_ON: { [C in Hooked]: Record<string, unknown> } = {
  UserMessage: { text: MASKED },
  AssistantMessage: { text: MASKED },
  ToolUse: {
    input: { command: `grep "${MASKED}" crm.csv`, timeout: 1000 },
    output: {
      stdout: `found ${MASKED}`,
      stderr: `API_KEY=${BAR}`,
      interrupted: false,
    },
  },
  ToolResult: {
    output: {
      stdout: `found ${MASKED}`,
      stderr: `API_KEY=${BAR}`,
      interrupted: false,
    },
  },
  ToolGroup: { isExpanded: true },
  CommandOutput: { text: MASKED },
  InfoNotice: { text: MASKED },
  AgentRow: { label: MASKED, body: MASKED },
  Spinner: { word: "Working", message: MASKED },
};

// InfoNotice is raised on the terminal alone.
const SURFACES_OF: { [C in Hooked]?: readonly Surface[] } = {
  InfoNotice: ["terminal"],
};

/**
 * Stands in for the engine beneath the mod and records the props each
 * component reached it with, by component.
 */
const world = (on: On, registered: string[] = []): Map<string, unknown[]> => {
  const seen = new Map<string, unknown[]>();
  on("command.register", (_, e) => {
    registered.push(e.name);

    return { value: { command: e.name } };
  });
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  on("session.end", (_, e) => ({ sessionId: e.sessionId }));
  on("ui.render", (_, e, next) => {
    seen.set(e.component, [...(seen.get(e.component) ?? []), e.props]);

    return next(e);
  });

  return seen;
};

const startSession = ($: Engine) =>
  $.session.start({ cwd: "/work", surface: "terminal", isInteractive: true });

/** Draws one component and answers the props that reached the engine. */
const drawn = async <C extends Hooked>(
  $: Engine,
  seen: Map<string, unknown[]>,
  surface: Surface,
  component: C,
  props: RenderPropsOf[C] = PROPS[component] as RenderPropsOf[C],
): Promise<unknown> => {
  seen.delete(component);
  const ui = await $.ui.mount({
    plugin: "privacy-mask",
    surface,
    component,
    props,
  });
  await ui.unmount();

  return seen.get(component)?.at(-1);
};

const hooked = Object.keys(PROPS) as Hooked[];

test(
  "while off, every hooked component reaches the engine untouched",
  OPTIONS,
  async ($, on) => {
    const seen = world(on);
    await startSession($);

    for (const component of hooked) {
      for (const surface of SURFACES_OF[component] ?? SURFACES) {
        expect(await drawn($, seen, surface, component)).toEqual(
          PROPS[component],
        );
      }
    }
  },
);

test(
  "while on, every hooked component's text is masked on both surfaces",
  OPTIONS,
  async ($, on) => {
    const seen = world(on);
    await startSession($);
    await $.command.run(MASK);

    for (const component of hooked) {
      for (const surface of SURFACES_OF[component] ?? SURFACES) {
        expect(await drawn($, seen, surface, component)).toEqual({
          ...PROPS[component],
          ...EXPECTED_ON[component],
        });
      }
    }
  },
);

test(
  "a ToolResult rewrite keeps the Bash output shape",
  OPTIONS,
  async ($, on) => {
    const seen = world(on);
    await startSession($);
    await $.command.run(MASK);
    const output = {
      ...BASH_OUTPUT,
      isImage: false,
      timedOutAfterMs: 120000,
      bashEditDiff: {
        files: [
          {
            filePath: "/work/.env",
            hunks: [
              {
                oldStart: 1,
                oldLines: 1,
                newStart: 1,
                newLines: 1,
                lines: ["-DB_PASS=old1", "+DB_PASS=new2"],
              },
            ],
          },
        ],
        moreFiles: 0,
      },
    };

    for (const surface of SURFACES) {
      const props = (await drawn($, seen, surface, "ToolResult", {
        ...PROPS.ToolResult,
        output,
      })) as {
        output: typeof output;
      };

      expect(Object.keys(props.output)).toEqual(Object.keys(output));
      expect(props.output).toEqual({
        ...output,
        stdout: `found ${MASKED}`,
        stderr: `API_KEY=${BAR}`,
        bashEditDiff: {
          ...output.bashEditDiff,
          files: [
            {
              filePath: "/work/.env",
              hunks: [
                {
                  oldStart: 1,
                  oldLines: 1,
                  newStart: 1,
                  newLines: 1,
                  lines: [`-DB_PASS=${BAR}`, `+DB_PASS=${BAR}`],
                },
              ],
            },
          ],
        },
      });
    }
  },
);

test(
  "an empty or masked-free text is drawn as it is while on",
  OPTIONS,
  async ($, on) => {
    const seen = world(on);
    await startSession($);
    await $.command.run(MASK);

    for (const surface of SURFACES) {
      const props = { ...PROPS.AssistantMessage, text: "All tests pass." };
      expect(await drawn($, seen, surface, "AssistantMessage", props)).toEqual(
        props,
      );
    }
  },
);

/** A tool input nested past what the mod trusts itself to mask. */
const deepInput = (): Record<string, unknown> => {
  let value: Record<string, unknown> = { secret: SAMPLE };

  for (let i = 0; i < 40; i++) {
    value = { inner: value };
  }

  return value;
};

test(
  "a mask that throws while on draws the placeholder, never the row",
  OPTIONS,
  async ($, on) => {
    const seen = world(on);
    await startSession($);
    await $.command.run(MASK);

    for (const surface of SURFACES) {
      seen.delete("ToolUse");
      const ui = await $.ui.mount({
        plugin: "privacy-mask",
        surface,
        component: "ToolUse",
        props: { ...PROPS.ToolUse, input: deepInput() },
      });

      expect((await ui.find({ type: "Text", text: PLACEHOLDER }))?.text).toBe(
        PLACEHOLDER,
      );
      expect(await ui.find({ text: "Piet" })).toBeUndefined();
      // Nothing of the row reached the engine to draw.
      expect(seen.get("ToolUse")).toBeUndefined();
      await ui.unmount();
    }
  },
);

test(
  "the same input while off is passed on untouched",
  OPTIONS,
  async ($, on) => {
    const seen = world(on);
    await startSession($);
    const props = { ...PROPS.ToolUse, input: deepInput() };

    for (const surface of SURFACES) {
      expect(await drawn($, seen, surface, "ToolUse", props)).toEqual(props);
    }
  },
);

test(
  "/mask toggles with its replies, for the person alone",
  OPTIONS,
  async ($, on) => {
    world(on);
    await startSession($);

    const turnedOn = await $.command.run(MASK);
    expect(turnedOn).toMatchObject({ isTextDisplayOnly: true });
    expect(turnedOn.text).toMatch(/^Masking is on\. Rows printed before now/);
    // Without this setting the live preview can show an answer unmasked.
    expect(turnedOn.text).toContain("Reduce motion in /config");
    expect(await $.command.run(MASK)).toEqual({
      text: "Masking is off.",
      isTextDisplayOnly: true,
    });
    expect((await $.command.run(MASK)).text).toMatch(/^Masking is on\./);
  },
);

test(
  "the masked label shows in the footer only while on",
  OPTIONS,
  async ($, on) => {
    const seen = world(on);
    await startSession($);
    const footer = async (surface: Surface): Promise<unknown> => {
      seen.delete("SessionMode");
      const ui = await $.ui.mount({
        plugin: "privacy-mask",
        surface,
        component: "SessionMode",
        props: { modes: ["focus"] },
      });
      await ui.unmount();

      const props = seen.get("SessionMode")?.at(-1) as
        { modes: readonly string[] } | undefined;

      return props?.modes;
    };

    for (const surface of SURFACES) {
      expect(await footer(surface)).toEqual(["focus"]);
    }

    await $.command.run(MASK);

    for (const surface of SURFACES) {
      expect(await footer(surface)).toEqual(["focus", "masked"]);
    }

    await $.command.run(MASK);

    for (const surface of SURFACES) {
      expect(await footer(surface)).toEqual(["focus"]);
    }
  },
);

test(
  "the switch survives a later session.start and a /clear",
  OPTIONS,
  async ($, on) => {
    const seen = world(on);
    await startSession($);
    await $.command.run(MASK);

    // A reload raises session.start again; a /clear raises session.end.
    await startSession($);
    await $.session.end({
      reason: "clear",
      sessionId: "s1",
      resume: { id: "s1" },
    });

    for (const surface of SURFACES) {
      expect(await drawn($, seen, surface, "UserMessage")).toEqual({
        ...PROPS.UserMessage,
        text: MASKED,
      });
    }
  },
);

test(
  "masking stays on when the stored switch is dropped, as the host may do at /clear",
  OPTIONS,
  async ($, on) => {
    // Stands in for a host that drops session state: reads answer no value
    // (the version stays the host's, so a later write still lands).
    let isDropped = false;
    on("state.get", async (_, e, next) => {
      const stored = await next(e);

      return isDropped
        ? { value: { value: undefined, version: stored.value?.version ?? 0 } }
        : stored;
    });
    const seen = world(on);
    await startSession($);
    await $.command.run(MASK);
    isDropped = true;

    for (const surface of SURFACES) {
      expect(await drawn($, seen, surface, "UserMessage")).toEqual({
        ...PROPS.UserMessage,
        text: MASKED,
      });
    }

    // /mask still switches off from the remembered value.
    expect((await $.command.run(MASK)).text).toBe("Masking is off.");
  },
);

test(
  "secret-named fields of any tool's input are masked whole",
  OPTIONS,
  async ($, on) => {
    const seen = world(on);
    await startSession($);
    await $.command.run(MASK);
    const props = {
      ...PROPS.ToolUse,
      tool: "mcp__crm__login",
      input: { user: "demo", password: "hunter2", api_key: "abc123", note: "" },
      output: undefined,
    };

    for (const surface of SURFACES) {
      expect(await drawn($, seen, surface, "ToolUse", props)).toEqual({
        ...props,
        input: { user: "demo", password: BAR, api_key: BAR, note: "" },
      });
    }
  },
);

test(
  "hooks pass session events on unchanged and register /mask",
  OPTIONS,
  async ($, on) => {
    const registered: string[] = [];
    world(on, registered);

    expect(await startSession($)).toEqual({ cwd: "/work" });
    expect(registered).toEqual(["mask"]);
  },
);

const maskWith = (args: string) => ({ ...MASK, args });

test("/mask on and /mask off set the switch; anything else changes nothing", async ($, on) => {
  world(on);
  await startSession($);

  expect((await $.command.run(maskWith("on"))).text).toContain("Masking is on.");
  expect((await $.command.run(maskWith(" ON "))).text).toContain("Masking is on.");
  expect((await $.command.run(maskWith("maybe"))).text).toBe(
    "Usage: /mask, /mask on or /mask off. Masking is on.",
  );
  expect((await $.command.run(maskWith("off"))).text).toBe("Masking is off.");
  expect((await $.command.run(maskWith("off"))).text).toBe("Masking is off.");
});

test("the error text of a failed call is masked", OPTIONS, async ($, on) => {
  const seen = world(on);
  await startSession($);
  const props = {
    ...PROPS.ToolResult,
    isErrored: true,
    output: `Error: Exit code 3 ${SAMPLE}`,
  };

  for (const surface of SURFACES) {
    // Off: the engine's own drawing, untouched.
    await $.command.run(maskWith("off"));
    expect(await drawn($, seen, surface, "ToolResult", props)).toEqual(props);

    await $.command.run(maskWith("on"));
    const ui = await $.ui.mount({
      plugin: "privacy-mask",
      surface,
      component: "ToolResult",
      props,
    });
    const text = await ui.find({ type: "Text" });
    expect(text?.text).toBe(`Error: Exit code 3 ${MASKED}`);
    expect(text?.props.color).toBe("error");
    await ui.unmount();
  }
});

test("an error that is no plain text is masked too", OPTIONS, async ($, on) => {
  world(on);
  await startSession($);
  await $.command.run(MASK);
  const ui = await $.ui.mount({
    plugin: "privacy-mask",
    surface: "terminal",
    component: "ToolResult",
    props: { ...PROPS.ToolResult, isErrored: true },
  });
  const text = (await ui.find({ type: "Text" }))?.text ?? "";
  expect(text).toContain(BAR);
  expect(text).not.toContain("piet@example.nl");
  expect(text).not.toContain("abc123");
  await ui.unmount();
});

const STEP = {
  turnId: "turn-1",
  index: 0,
  model: "claude-test",
  messageCount: 1,
} as const;
const text = (index: number, value: string): TurnStepChunk => ({
  kind: "text",
  index,
  text: value,
});

/** Streams the chunks beneath the mod; `log` tells sent and received apart. */
const streaming = (
  on: On,
  chunks: TurnStepChunk[],
  log: string[],
  during?: (sent: number) => Promise<void>,
) => {
  on("turn.step", async function* (_, e): AsyncGenerator<
    TurnStepChunk,
    TurnStepResult
  > {
    let sent = 0;

    for (const chunk of chunks) {
      log.push(`sent ${chunk.kind === "text" ? chunk.text : chunk.kind}`);
      yield chunk;
      sent += 1;
      await during?.(sent);
    }

    return {
      turnId: e.turnId,
      index: e.index,
      answer: "whole",
      toolUses: [],
      stopReason: "end_turn",
      usage: null,
    };
  });
};

const readStep = async ($: Engine, log: string[]) => {
  const stream = $.turn.step(STEP);
  const received: TurnStepChunk[] = [];
  let item = await stream.next();

  while (item.done !== true) {
    const chunk = item.value;
    received.push(chunk);
    log.push(`got ${chunk.kind === "text" ? chunk.text : chunk.kind}`);
    item = await stream.next();
  }

  return { received, result: item.value };
};

const REPLY = [
  text(0, "Mail pi"),
  text(0, "et@example.nl"),
  text(1, "Second"),
];

test("while on, an answer is held until its block is whole, then passed on in one piece", async ($, on) => {
  const log: string[] = [];
  world(on);
  streaming(on, REPLY, log);
  await startSession($);
  await $.command.run(MASK);

  const { received, result } = await readStep($, log);
  expect(received).toEqual([
    text(0, "Mail piet@example.nl"),
    text(1, "Second"),
  ]);
  expect(result.answer).toBe("whole");
  expect(log.indexOf("got Mail piet@example.nl")).toBeGreaterThan(
    log.indexOf("sent et@example.nl"),
  );
  // Block 0 does not wait for the whole reply.
  expect(log.indexOf("got Mail piet@example.nl")).toBeLessThan(
    log.indexOf("got Second"),
  );
});

test("while off, an answer streams as it comes", async ($, on) => {
  const log: string[] = [];
  world(on);
  streaming(on, REPLY, log);
  await startSession($);

  const { received } = await readStep($, log);
  expect(received).toEqual(REPLY);
  expect(log.indexOf("got Mail pi")).toBeLessThan(
    log.indexOf("sent et@example.nl"),
  );
});

test("masking switched on during an answer holds the rest of it", async ($, on) => {
  const log: string[] = [];
  world(on);
  const chunks = [text(0, "a"), text(0, "b"), text(0, "c"), text(0, "d")];
  streaming(on, chunks, log, async (sent) => {
    if (sent === 2) {
      await $.command.run(maskWith("on"));
    }
  });
  await startSession($);

  const { received } = await readStep($, log);
  expect(received).toEqual([text(0, "a"), text(0, "b"), text(0, "cd")]);
  expect(log.indexOf("got b")).toBeLessThan(log.indexOf("sent c"));
  expect(log.indexOf("got cd")).toBeGreaterThan(log.indexOf("sent d"));
});

test("the status line is masked while on", OPTIONS, async ($, on) => {
  const seen = world(on);
  await startSession($);
  const props = {
    text: `main · ${SAMPLE}`,
    isManaged: false,
    isWorking: false,
    maxRows: 5,
    columns: 120,
  };
  const draw = async (value: string | null) => {
    const ui = await $.ui.mount({
      plugin: "privacy-mask",
      surface: "terminal",
      component: "StatusLine",
      props: { ...props, text: value },
    } as never);
    await ui.unmount();

    return (seen.get("StatusLine")?.at(-1) as { text: string | null }).text;
  };

  expect(await draw(props.text)).toBe(props.text);
  await $.command.run(MASK);
  expect(await draw(props.text)).toBe(`main · ${MASKED}`);
  expect(await draw(null)).toBeNull();
});

test("a failed call's row is the mod's own, with its error once", OPTIONS, async ($, on) => {
  const seen = world(on);
  await startSession($);
  const props = {
    ...PROPS.ToolUse,
    tool: "Bash",
    input: { command: `cat ${SAMPLE}` },
    isErrored: true,
    output: `Error: Exit code 3 ${SAMPLE}`,
  };
  const texts = async (surface: "terminal" | "desktop", id: string) => {
    const ui = await $.ui.mount({
      plugin: "privacy-mask",
      surface,
      component: "ToolUse",
      props: { ...props, tool_use_id: id },
    });
    const found = (await ui.findAll({ type: "Text" })).map(({ text }) => text);
    await ui.unmount();

    return found;
  };

  for (const surface of SURFACES) {
    await $.command.run(maskWith("off"));
    expect(await drawn($, seen, surface, "ToolUse", props)).toEqual(props);

    await $.command.run(maskWith("on"));
    // On its own: the ToolResult row below it draws the error.
    expect(await texts(surface, "alone")).toEqual([`Bash(cat ${MASKED})`]);

    // In a group the mod unfolded there is no such row.
    await drawn($, seen, surface, "ToolGroup", {
      ...PROPS.ToolGroup,
      calls: [
        {
          tool_use_id: "grouped",
          tool: "Bash",
          input: props.input,
          isRunning: false,
          isErrored: true,
          isInterrupted: false,
          output: props.output,
        },
      ],
    });
    expect(await texts(surface, "grouped")).toEqual([
      `Bash(cat ${MASKED})`,
      `Error: Exit code 3 ${MASKED}`,
    ]);
  }
});
