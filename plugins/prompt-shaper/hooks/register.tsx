import { atom, read, update } from "claude-code";
import type { EngineInterface, PluginOptions, Register } from "claude-code";

import type { Step } from "../types";

type Engine = EngineInterface;

const COMMAND = "shape";
const COMMAND_DESCRIPTION =
  "Turn a prompt into a clear brief in the prompt box";
const COMMAND_HINT = "<your prompt>";

const DEFAULT_MIN_LENGTH = 400;
const LOWEST_MIN_LENGTH = 100;
const MODELS = ["haiku", "sonnet"] as const;
const DEFAULT_MODEL = "haiku";
const MIN_TOKENS = 2048;
const TIMEOUT_MS = 30_000;
// A longer text passes unshaped: it is mostly pasted, and its rewrite would
// take long and could be cut off.
const MAX_LENGTH = 8000;
// A rewrite is about as long as its text. A token is some 3 characters, so
// half the characters leaves room to spare, plus some for the headings.
const TOKENS_PER_CHARACTER = 0.5;
const EXTRA_TOKENS = 1024;
const MS_PER_CHARACTER = 5;
// A text of at least this many lines, most of them code or log, is a paste.
const MIN_PASTED_LINES = 8;
const PASTED_SHARE = 0.6;
// From this many headings or labels, or list items under a line of text, a
// prompt has a structure of its own.
const MIN_HEADINGS = 2;
const MIN_LIST_ITEMS = 3;
// A tidied text and its original share most words, an answer to it does not:
// measured, at least 0.7 against at most 0.4. Few words say too little.
const MIN_SHARED = 0.55;
const MIN_WORDS = 10;
const MAX_QUESTIONS = 3;
// Keeps one odd question from filling the row; a real question is far shorter.
const MAX_QUESTION_LENGTH = 300;
const SEND_AS_IS = ">>";
// The box keeps a dropped prompt; it is emptied once it shows up there.
const CLEAR_TRIES = 20;
const CLEAR_STEP_MS = 50;

// Theme keys only, never fixed colours: `claude` is the theme's accent.
const ACCENT = "claude";
const DANGER = "error";

const QUESTIONS_SYSTEM = `You review a prompt someone wants to send to a coding assistant. First decide whether it is ready
to send as it is. Judge how it is written, not how much detail it gives.
Ready: whole sentences that follow each other, and one clear goal or a few clearly separate ones.
It needs no headings or list. Open details are fine: the assistant can look in the project and ask.
Not ready: a stream of thought. Signs are run-on sentences, a wish that is taken back or doubted in
the same breath ("maybe", "or not", "not sure"), subjects added as they come up ("oh and", "also"),
wishes that contradict each other, or no clear picture of what has to be made.
A ready prompt gets no questions. Otherwise find at most three things that are missing, unclear or
contradict each other and that would change the result. Ask each as one short question in the
language of the prompt. If nothing important is missing, ask nothing.
Reply with JSON only: {"isReady": true or false, "questions": ["..."]}`;

const BRIEF_SYSTEM = `Rewrite the prompt into a brief for a coding assistant, in the language of the prompt.
Keep every fact, name, path and requirement; add nothing that was not said or answered. Use
exactly these Markdown sections: ## Task, ## Context, ## Constraints, ## Done when. Leave a
section out only if there is nothing for it. Reply with the brief only.`;

// For a run whose questions were all skipped: no answers to build a brief on,
// so the text is only made easier to read.
const TIDY_SYSTEM = `Rewrite the text so it reads clearly, in the language of the text. Keep every fact, name,
path and requirement, and the writer's intent. Fix order, grammar and typos; use short
paragraphs or a list where that helps. Add no headings, sections, assumptions or information
that is not in the text. Reply with the rewritten text only.`;

const TEXT_DROP = "prompt-shaper is reading your prompt.";
const TEXT_USAGE = "Usage: /shape <your prompt>";
const TEXT_BUSY = "prompt-shaper is already busy with a prompt.";
const TEXT_STARTED = "Shaping your prompt.";
const TEXT_NOT_STARTED = "prompt-shaper could not start.";
const TEXT_READY = "Brief ready in the prompt box. Edit and send it.";
const TEXT_TIDY_READY = "Tidied text ready in the prompt box. Edit and send it.";
const TEXT_FAILED = "Could not shape the prompt; your text is back in the box.";
const TEXT_NOT_TIDIED =
  "Could not tidy your text. It is back in the box: press Enter to send it.";
const TEXT_CLEAR = "Your prompt is clear already: sent as it is.";
const TEXT_CLEAR_IN_BOX =
  "Your prompt is clear already. Press Enter to send it.";
const TEXT_READING = "◇ prompt-shaper · reading your prompt…";
const TEXT_WRITING = "◇ prompt-shaper · writing the brief…";
const TEXT_TIDYING = "◇ prompt-shaper · tidying your text…";
const TEXT_BRIEF_ROW = "◇ prompt-shaper · the brief is in the prompt box";
const TEXT_TIDY_ROW =
  "◇ prompt-shaper · the tidied text is in the prompt box";
const TEXT_TOO_LONG =
  "This text is too long to shape (over 8,000 characters). It is back in the prompt box.";
const TEXT_ANSWER_HINT =
  "Answer in the prompt box and press Enter. Start with >> to send Claude a message instead.";
const answerNoted = (number: number, total: number): string =>
  `prompt-shaper noted answer ${number} of ${total}.`;
const TEXT_HELD =
  "◇ prompt-shaper · the prompt box did not take this text; copy it from here:";
const TEXT_LOST = "◇ prompt-shaper · this run was lost in a reload.";

const stepAtom = atom(
  { plugin: "prompt-shaper", key: "step" } as const,
  "idle",
);
const questionsAtom = atom(
  { plugin: "prompt-shaper", key: "questions" } as const,
  [],
);
const indexAtom = atom({ plugin: "prompt-shaper", key: "index" } as const, 0);
const answersAtom = atom(
  { plugin: "prompt-shaper", key: "answers" } as const,
  [],
);

// Module variables, never in `$.state`, never written or logged.
// Counts runs; `activeRun` is the one under way, null when none is. A request
// or press of an older run finds it changed and does nothing.
let runId = 0;
let activeRun: number | null = null;
// The caught prompt of the active run.
let original: string | null = null;
// Whether that run was asked for with `/shape`: then a clear prompt is shaped too.
let isAskedFor = false;
// The text the held row shows when the prompt box refused it.
let heldText: string | null = null;

// The original a brief in the box replaced, until a prompt is sent.
let replaced: { original: string; brief: string; isTidy: boolean } | null =
  null;

type Settings = { minLength: number; model: string };

/** The options, each falling back to its default when missing or out of range. */
const readSettings = (options: PluginOptions | undefined): Settings => {
  const minLength = options?.minLength;
  const model = options?.model;

  return {
    minLength:
      typeof minLength === "number" &&
      Number.isFinite(minLength) &&
      minLength >= LOWEST_MIN_LENGTH
        ? minLength
        : DEFAULT_MIN_LENGTH,
    model:
      typeof model === "string" && (MODELS as readonly string[]).includes(model)
        ? model
        : DEFAULT_MODEL,
  };
};

/** Runs own work so that a failure never reaches the event or the person. */
const safely = async (work: () => Promise<void>): Promise<void> => {
  try {
    await work();
  } catch {
    // Nothing is logged: the prompt may hold client details.
  }
};

// A list item is prose, whatever it ends in.
const LIST_ITEM = /^\s*(?:[-*•]|\d+[.)])\s/;
const PASTED_LINE = [
  // A stack frame: `#3 /var/…`, `at run (…)`, `File "x.py", line 3`.
  /^\s*(?:#\d+\s|at\s+\S+[ (:]|File ")/,
  // A log line: a date, a time or a [tag] first.
  /^\s*\[?(?:\d{4}-\d{2}-\d{2}|\d{1,2}[:/.-]\d{2}[:/.-]\d{2})/,
  /^\s*\[[\w .:-]+\]\s/,
  // `src/app.ts:12`, `… on line 12`, `TypeError: …`.
  /^\s*[\w./-]+\.\w{1,5}:\d+/,
  /\bon line \d+/,
  /\b\w*(?:Error|Exception|Warning)\b.*:/,
  // Code, markup, JSON and diffs.
  /[;{}]\s*$/,
  /^\s*(?:[<}\])]|\/\/|\/\*|"[\w-]+"\s*:|[+@]{1,2}\s?\S)/,
];

/** Whether most lines are a log, a trace or code: nothing to rewrite. */
const looksPasted = (text: string): boolean => {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  const pasted = lines.filter(
    (line) =>
      !LIST_ITEM.test(line) &&
      PASTED_LINE.some((pattern) => pattern.test(line)),
  );

  return (
    lines.length >= MIN_PASTED_LINES &&
    pasted.length >= lines.length * PASTED_SHARE
  );
};

const HEADING_LINE = [
  // `## Task`, `**Task**`, `**Task:** …`.
  /^\s*#{1,6}\s+\S/,
  /^\s*\*\*[^*\n]{1,60}\*\*:?(?:\s|$)/,
  // `Task:` or `Done when: …`: a few words, starting with a capital.
  /^\s*\p{Lu}[\p{L}\p{N}-]*(?: [\p{L}\p{N}-]+){0,3}:(?:\s|$)/u,
  // `<task>` on a line of its own.
  /^\s*<[a-z][\w-]*>\s*$/i,
];

/** Whether the writer gave the text sections or a list: it needs no shaping. */
const hasStructure = (text: string): boolean => {
  const lines = text.split("\n").filter((line) => line.trim() !== "");
  const items = lines.filter((line) => LIST_ITEM.test(line)).length;
  const headings = lines.filter((line) =>
    HEADING_LINE.some((pattern) => pattern.test(line)),
  ).length;

  return (
    headings >= MIN_HEADINGS ||
    (items >= MIN_LIST_ITEMS && items < lines.length)
  );
};

/** The last part of a path, for the one line of context the model gets. */
const folderName = (root: string): string => {
  const parts = root.split(/[\\/]+/).filter((part) => part !== "");

  return parts[parts.length - 1] ?? "";
};

const asQuestions = (values: unknown[]): string[] =>
  values
    .filter((value): value is string => typeof value === "string")
    .map((value) => value.trim())
    .filter((value) => value !== "")
    .slice(0, MAX_QUESTIONS)
    .map((value) =>
      value.length > MAX_QUESTION_LENGTH
        ? `${value.slice(0, MAX_QUESTION_LENGTH - 1)}…`
        : value,
    );

/**
 * The questions in the model's reply: the `questions` list of its JSON, else
 * the first strings found in it (bar the key itself), else none.
 */
const parseQuestions = (reply: string): string[] => {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");

  if (start !== -1 && end > start) {
    try {
      const parsed: unknown = JSON.parse(reply.slice(start, end + 1));

      if (typeof parsed === "object" && parsed !== null) {
        const list = (parsed as { questions?: unknown }).questions;

        return Array.isArray(list) ? asQuestions(list) : [];
      }
    } catch {
      // Not JSON as a whole: fall back to the strings in it below.
    }
  }

  const strings: unknown[] = [];

  for (const match of reply.matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) {
    try {
      const value: unknown = JSON.parse(`"${match[1] ?? ""}"`);

      if (value !== "questions") {
        strings.push(value);
      }
    } catch {
      // A broken escape: skip that string.
    }
  }

  return asQuestions(strings);
};

/** Whether the model's reply calls the prompt ready to send as it is. */
const isCalledReady = (reply: string): boolean => {
  try {
    const parsed: unknown = JSON.parse(
      reply.slice(reply.indexOf("{"), reply.lastIndexOf("}") + 1),
    );

    return (
      typeof parsed === "object" &&
      parsed !== null &&
      (parsed as { isReady?: unknown }).isReady === true
    );
  } catch {
    return false;
  }
};

/**
 * Whether the run only gets its text tidied: questions were asked and none
 * of them was answered.
 */
const isTidyRun = (
  questions: readonly string[],
  answers: readonly (string | null)[],
): boolean =>
  questions.length > 0 &&
  !answers.some((answer) => typeof answer === "string");

const wordsOf = (text: string): Set<string> =>
  new Set(text.toLowerCase().match(/\p{Script=Latin}{4,}/gu) ?? []);

/**
 * Whether a tidied text still is the person's own. A small model at times
 * answers the text, or says it cannot do what it asks, where it should only
 * rewrite it. Both texts must then consist mostly of words they share.
 */
const isSameText = (text: string, tidied: string): boolean => {
  const before = wordsOf(text);
  const after = wordsOf(tidied);
  const shared = [...before].filter((word) => after.has(word)).length;

  return (
    before.size < MIN_WORDS ||
    shared >= Math.max(before.size, after.size) * MIN_SHARED
  );
};

/** The brief request's prompt: the original, then each answered question. */
const briefPrompt = (
  text: string,
  questions: readonly string[],
  answers: readonly (string | null)[],
): string => {
  const pairs = questions.flatMap((question, index) => {
    const answer = answers[index];

    return typeof answer === "string" ? [`Q: ${question} A: ${answer}`] : [];
  });

  return pairs.length === 0 ? text : `${text}\n\nAnswers:\n${pairs.join("\n")}`;
};

/**
 * One side request; the reply's text, or null when it was not answered.
 * `rewritten` is how long a text the reply rewrites: a reply that runs out of
 * room comes back as answered, so it gets room and time to match.
 */
const ask = async (
  $: Engine,
  settings: Settings,
  system: string,
  prompt: string,
  rewritten = 0,
): Promise<string | null> => {
  try {
    const result = await $.model.complete({
      model: settings.model,
      system,
      prompt,
      maxTokens: Math.max(
        MIN_TOKENS,
        Math.ceil(rewritten * TOKENS_PER_CHARACTER) + EXTRA_TOKENS,
      ),
      timeoutMs: TIMEOUT_MS + rewritten * MS_PER_CHARACTER,
    });

    return result.isAnswered ? result.text : null;
  } catch {
    // Only a request the engine refuses to send rejects (a blocked model).
    return null;
  }
};

/** Back to no run in `$.state`; the row then draws nothing. */
const resetState = async ($: Engine): Promise<void> => {
  await update($, stepAtom, () => "idle");
  await update($, questionsAtom, () => []);
  await update($, indexAtom, () => 0);
  await update($, answersAtom, () => []);
};

/** `text` with the `>>` marker in front, unless it already starts with one. */
const withMarker = (text: string): string =>
  text.startsWith(SEND_AS_IS) ? text : `${SEND_AS_IS} ${text}`;

/**
 * Puts text in the prompt box: over an empty box, or after what was typed
 * meanwhile with a blank line between, so nothing typed is lost. Whether the
 * box took it.
 *
 * `isMarked` starts the box with the `>>` marker, so sending a brief does not
 * get it caught and shaped again. The guard only honours the marker at the
 * very start, so with text typed meanwhile the box is rewritten as marker,
 * that text, then the brief.
 */
const fillBox = async (
  $: Engine,
  text: string,
  isMarked = false,
): Promise<boolean> => {
  let draft: string | null = null;

  try {
    draft = (await $.prompt.read()).text;
  } catch {
    // Unknown box: append without a separator, which never overwrites.
    draft = null;
  }

  const marked = (body: string): string => (isMarked ? withMarker(body) : body);

  try {
    let result;

    if (draft !== null && draft.trim() === "") {
      result = await $.prompt.fill({ text: marked(text), mode: "replace" });
    } else if (draft !== null && isMarked) {
      // No fill mode inserts at the start, so the box is rewritten from the
      // draft just read; a key pressed between that read and this fill is lost.
      result = await $.prompt.fill({
        text: marked(`${draft}\n\n${text}`),
        mode: "replace",
      });
    } else {
      result = await $.prompt.fill({
        text: draft === null ? text : `\n\n${text}`,
        mode: "append",
      });
    }

    return result.isFilled;
  } catch {
    return false;
  }
};

// Claude Code wraps a longer paste in these tags in the submitted prompt.
const PASTE_TAGS =
  /<pasted_content id="([^"\n]{1,40})">\n?([\s\S]*?)\n?<\/pasted_content id="\1">/g;

/** The text as the person knows it: a paste without the tags around it. */
const withoutPasteTags = (text: string): string =>
  text.replace(PASTE_TAGS, (_match, _id: string, pasted: string) => pasted);

// How the box shows a longer paste, while the submitted prompt holds its text.
const PASTE_LABEL = /\[Pasted text #\d+(?: \+\d+ lines?)?\]/;

/** Whether the box holds `target`, with any paste in it shown as its label. */
const isSameDraft = (draft: string, target: string): boolean => {
  const parts = draft.split(PASTE_LABEL);
  const first = parts[0] ?? "";
  const last = parts[parts.length - 1] ?? "";

  if (parts.length === 1) {
    return draft === target;
  }
  if (!target.startsWith(first)) {
    return false;
  }

  // The parts between the labels must follow each other in the prompt.
  let from = first.length;

  for (const part of parts.slice(1, -1)) {
    const at = target.indexOf(part, from);

    if (at === -1) {
      return false;
    }

    from = at + part.length;
  }

  return target.length - last.length >= from && target.endsWith(last);
};

/**
 * Empties the prompt box of a prompt the guard just dropped, so the person
 * can type an answer at once. The engine puts the text back after the hook
 * answered, so this waits for it to show up. Leaves the box alone as soon as
 * it holds anything else: that is the person's own typing.
 */
const clearDropped = async ($: Engine, dropped: string): Promise<void> => {
  const target = dropped.trim();

  for (let i = 0; i < CLEAR_TRIES; i += 1) {
    await $.clock.sleep(CLEAR_STEP_MS);
    const draft = (await $.prompt.read()).text.trim();

    if (isSameDraft(draft, target)) {
      await $.prompt.fill({ text: "", mode: "replace" });

      return;
    }

    if (draft !== "") {
      return;
    }
  }
};

// An `@path` mention: the engine expands it only for a prompt sent from the
// box, never for one a plugin sends.
const MENTION = /(^|\s)@\S/;

/**
 * Sends the original exactly as it was entered, as the person's own prompt.
 * A plugin origin passes the guard, so it is not caught again. Whether it was
 * sent.
 */
const sendOriginal = async ($: Engine, text: string): Promise<boolean> => {
  // Sent by the mod, its file mentions would reach the model as plain text:
  // it goes back to the box instead (marked), where Enter expands them.
  if (MENTION.test(text)) {
    return false;
  }

  try {
    const result = await $.prompt.submit({ text, asUser: true });

    return result.drop === undefined;
  } catch {
    return false;
  }
};

/**
 * Shows a text the box refused in the row instead, so it is not lost. Only
 * while no new run started during the fill.
 */
const holdText = async ($: Engine, text: string): Promise<void> => {
  if (activeRun !== null) {
    return;
  }

  heldText = text;
  await safely(async () => {
    await update($, stepAtom, (step) => (step === "idle" ? "held" : step));
  });
};

/** Forgets the original a brief replaced, and closes the row offering it. */
const dropReplaced = async ($: Engine): Promise<void> => {
  if (replaced === null) {
    return;
  }

  replaced = null;
  await update($, stepAtom, (step) => (step === "ready" ? "idle" : step));
};

/**
 * Swaps the brief in the prompt box for the original. Text around the brief
 * stays; when the brief was edited the original goes below it. Marked with
 * `>>`, so Enter sends it unchanged.
 */
const putOriginalBack = async ($: Engine): Promise<void> => {
  const kept = replaced;

  if (kept === null) {
    return;
  }

  await dropReplaced($);
  let isFilled = false;

  try {
    const draft = (await $.prompt.read()).text;

    if (draft.includes(kept.brief)) {
      // A function, as `$&` in the original must not be read as a pattern.
      const text = withMarker(draft.replace(kept.brief, () => kept.original));
      isFilled = (await $.prompt.fill({ text, mode: "replace" })).isFilled;
    } else {
      isFilled = await fillBox($, kept.original, true);
    }
  } catch {
    isFilled = false;
  }

  if (!isFilled) {
    await holdText($, withMarker(kept.original));
  }
};

/**
 * Ends `run` when it is still the active one. The brief (or tidied text) goes
 * to the prompt box; on Cancel, and when the prompt is clear already, the
 * original is sent as entered; a tidied text that is not the person's own
 * (`untidied`) puts the original in the box, marked; on failure and `/clear` (`restore`) the
 * original goes back to the box. Taken synchronously, so a
 * late reply or a second press finds the run gone.
 */
const endRun = async (
  $: Engine,
  run: number,
  outcome: "brief" | "tidy" | "cancel" | "clear" | "untidied" | "restore" | "failed",
  brief = "",
): Promise<void> => {
  if (run !== activeRun) {
    return;
  }

  activeRun = null;
  const isShaped = outcome === "brief" || outcome === "tidy";
  const entered = original ?? "";
  const plain = withoutPasteTags(entered);
  const text = isShaped ? brief : plain;
  original = null;

  await safely(() => resetState($));

  if (text === "") {
    return;
  }

  const isSending = outcome === "cancel" || outcome === "clear";

  if (isSending && (await sendOriginal($, entered))) {
    if (outcome === "clear") {
      $.ui.toast(TEXT_CLEAR);
    }

    return;
  }

  // A brief, or an original whose send was refused, carries the marker:
  // pressing Enter then sends it unchanged instead of shaping it again.
  const isMarked = isShaped || isSending || outcome === "untidied";

  if (await fillBox($, text, isMarked)) {
    if (isShaped && activeRun === null) {
      replaced = { original: plain, brief, isTidy: outcome === "tidy" };
      await safely(async () => {
        await update($, stepAtom, (step) => (step === "idle" ? "ready" : step));
      });
    }

    if (outcome === "brief") {
      $.ui.toast(TEXT_READY);
    } else if (outcome === "tidy") {
      $.ui.toast(TEXT_TIDY_READY);
    } else if (outcome === "clear") {
      $.ui.toast(TEXT_CLEAR_IN_BOX);
    } else if (outcome === "untidied") {
      $.ui.toast(TEXT_NOT_TIDIED);
    } else if (outcome === "failed") {
      $.ui.toast(TEXT_FAILED);
    }

    return;
  }

  // A brief keeps its marker here too, so copying and sending it passes.
  await holdText($, isMarked ? withMarker(text) : text);
};

/**
 * Asks for the brief once the questions are done; when every question was
 * skipped, for the tidied text instead.
 */
const writeBrief = async (
  $: Engine,
  settings: Settings,
  run: number,
): Promise<void> => {
  if (run !== activeRun || original === null) {
    return;
  }

  const text = withoutPasteTags(original);

  const questions = await read($, questionsAtom);
  const answers = await read($, answersAtom);
  const isTidy = isTidyRun(questions, answers);
  const prompt = isTidy ? text : briefPrompt(text, questions, answers);
  const reply = await ask(
    $,
    settings,
    isTidy ? TIDY_SYSTEM : BRIEF_SYSTEM,
    prompt,
    prompt.length,
  );
  const brief = reply?.trim() ?? "";

  if (brief !== "" && isTidy && !isSameText(text, brief)) {
    await endRun($, run, "untidied");

    return;
  }

  await endRun(
    $,
    run,
    brief === "" ? "failed" : isTidy ? "tidy" : "brief",
    brief,
  );
};

/** Moves `run` on to writing, when it is still active, and asks for the brief. */
const toWriting = async (
  $: Engine,
  settings: Settings,
  run: number,
): Promise<void> => {
  let isWriting = false;
  await update($, stepAtom, (step) => {
    isWriting = run === activeRun && (step === "reading" || step === "asking");

    return isWriting ? "writing" : step;
  });

  if (isWriting) {
    await writeBrief($, settings, run);
  }
};

/** The question request; then the questions, or straight to writing. */
const readPrompt = async (
  $: Engine,
  settings: Settings,
  run: number,
): Promise<void> => {
  if (run !== activeRun || original === null) {
    return;
  }

  const text = withoutPasteTags(original);

  let folder = "";

  try {
    folder = folderName(await $.session.root());
  } catch {
    folder = "";
  }

  const reply = await ask(
    $,
    settings,
    QUESTIONS_SYSTEM,
    `Project folder: ${folder === "" ? "unknown" : folder}\n\nPrompt:\n${text}`,
  );

  if (run !== activeRun) {
    return;
  }

  if (reply === null) {
    await endRun($, run, "failed");

    return;
  }

  if (!isAskedFor && isCalledReady(reply)) {
    await endRun($, run, "clear");

    return;
  }

  const questions = parseQuestions(reply);

  if (questions.length === 0) {
    await toWriting($, settings, run);

    return;
  }

  // Each write checks the run again: a Cancel between them leaves no
  // questions of an ended run behind.
  await update($, questionsAtom, (current) =>
    run === activeRun ? questions : current,
  );
  await update($, indexAtom, (current) => (run === activeRun ? 0 : current));
  await update($, answersAtom, (current) => (run === activeRun ? [] : current));
  await update($, stepAtom, (step) =>
    run === activeRun && step === "reading" ? "asking" : step,
  );
};

/**
 * Starts a run on `text` when none is under way; whether it started.
 * `isAsked` is a run started with `/shape`. The
 * step is taken in one synchronous update, so two starts cannot both win.
 * The run's requests go on unawaited.
 */
const startRun = async (
  $: Engine,
  settings: Settings,
  text: string,
  isAsked = false,
): Promise<boolean> => {
  // The run is taken inside the updater, so no drawing in between finds the
  // step moved but no run behind it.
  let claimed: number | null = null;

  try {
    await update($, stepAtom, (step) => {
      if (claimed !== null && claimed === activeRun) {
        // A retry of this same update: the run is already ours.
        return "reading";
      }

      if ((step !== "idle" && step !== "ready") || activeRun !== null) {
        return step;
      }

      runId += 1;
      claimed = runId;
      activeRun = claimed;
      original = text;
      isAskedFor = isAsked;
      heldText = null;
      replaced = null;

      return "reading";
    });
  } catch (error) {
    // The step was not written: the run never started.
    abandonRun(claimed);
    throw error;
  }

  if (claimed === null) {
    return false;
  }

  const run: number = claimed;

  void (async () => {
    try {
      await update($, questionsAtom, (current) =>
        run === activeRun ? [] : current,
      );
      await update($, indexAtom, (current) =>
        run === activeRun ? 0 : current,
      );
      await update($, answersAtom, (current) =>
        run === activeRun ? [] : current,
      );
      await readPrompt($, settings, run);
    } catch {
      await safely(() => endRun($, run, "failed"));
    }
  })();

  return true;
};

/**
 * Drops `run` without putting anything in the box: for a run whose prompt
 * is being sent after all. Its late replies find it gone.
 */
const abandonRun = (run: number | null): void => {
  if (run !== null && run === activeRun) {
    activeRun = null;
    original = null;
  }
};

/**
 * Runs a step of `run`; should it fail, the run ends as failed and the
 * original goes back to the box.
 */
const orFail = async (
  $: Engine,
  run: number,
  work: () => Promise<void>,
): Promise<void> => {
  try {
    await work();
  } catch {
    await safely(() => endRun($, run, "failed"));
  }
};

type Recorded = { number: number; total: number; isLast: boolean };

/**
 * Records the answer (null when skipped) to the open question of `run`, once:
 * the index moves on in one synchronous update. `drawn` is the question a
 * button was drawn for; null takes whichever is open (an answer typed in the
 * prompt box). `isSkipAll` skips that question and every one after it.
 * Which question was answered, or null when none of `run` was open.
 */
const recordAnswer = async (
  $: Engine,
  run: number,
  drawn: number | null,
  answer: string | null,
  isSkipAll = false,
): Promise<Recorded | null> => {
  const questions = await read($, questionsAtom);
  // -1 while no question was taken; set inside the updater, which may rerun.
  let taken = -1;
  await update($, indexAtom, (index) => {
    const isOpen =
      run === activeRun &&
      index < questions.length &&
      (drawn === null || index === drawn);
    taken = isOpen ? index : -1;

    if (!isOpen) {
      return index;
    }

    return isSkipAll ? questions.length : index + 1;
  });

  if (taken === -1) {
    return null;
  }

  const at = taken;
  await update($, answersAtom, (answers) => {
    const next = [...answers];
    next[at] = answer;

    for (let i = at + 1; isSkipAll && i < questions.length; i += 1) {
      next[i] = null;
    }

    return next;
  });

  return {
    number: at + 1,
    total: questions.length,
    isLast: isSkipAll || at + 1 >= questions.length,
  };
};

/** A button's answer: records it, then writes once the last one is in. */
const answerQuestion = async (
  $: Engine,
  settings: Settings,
  run: number,
  drawn: number,
  answer: string | null,
  isSkipAll = false,
): Promise<void> => {
  const recorded = await recordAnswer($, run, drawn, answer, isSkipAll);

  if (recorded?.isLast === true) {
    await toWriting($, settings, run);
  }
};

/** Cancel at any step: the original is sent exactly as it was entered. */
const cancel = async ($: Engine, run: number | null): Promise<void> => {
  if (run !== null && run === activeRun) {
    await endRun($, run, "cancel");

    return;
  }

  // A row with no run behind it (lost in a reload, a held text, or the way
  // back to the original): close it.
  if (activeRun === null) {
    heldText = null;
    replaced = null;
    await resetState($);
  }
};

const stripMarker = (text: string): string => {
  const rest = text.slice(SEND_AS_IS.length);

  return rest.startsWith(" ") ? rest.slice(1) : rest;
};

export const register: Register = (on, options) => {
  const settings = readSettings(options);

  // Fires at the session's start and at every reload: it registers, never
  // resets, so a reload keeps the state.
  on("session.start", async ($, e, next) => {
    await safely(async () => {
      await $.command.register({
        name: COMMAND,
        description: COMMAND_DESCRIPTION,
        argumentHint: COMMAND_HINT,
      });
    });

    return next(e);
  });

  // `/clear` and a resume into another chat wipe `$.state`: a run under way
  // ends and its prompt goes back.
  on("session.end", ($, e, next) => {
    if (e.reason === "clear" || e.reason === "resume") {
      heldText = null;
      void safely(() => dropReplaced($));

      if (activeRun !== null) {
        // Back to the box, never sent: the person just left that chat.
        void safely(() => endRun($, activeRun ?? 0, "restore"));
      }
    }

    return next(e);
  });

  // The guard: the only hook that changes an event, by dropping a caught
  // prompt or an answer, or removing the `>>` marker.
  on("prompt.submit", async ($, e, next) => {
    const isTyped =
      e.origin.kind === "composer" &&
      e.isMeta !== true &&
      e.command === undefined;

    const raw = e.text.trimStart();
    // Pasted, the marker stands inside the paste's tags: they go with it.
    const typed = raw.startsWith(SEND_AS_IS)
      ? raw
      : withoutPasteTags(raw).trimStart();

    if (isTyped && typed.startsWith(SEND_AS_IS)) {
      void safely(() => dropReplaced($));

      return next({ ...e, text: stripMarker(typed) });
    }

    // While a question is open, a prompt typed in the box is its answer,
    // also when typed while a turn runs. One with images passes on.
    const answerRun = activeRun;
    const answer = withoutPasteTags(e.text).trim();

    if (
      isTyped &&
      answerRun !== null &&
      answer !== "" &&
      (e.attachments === undefined || e.attachments.length === 0)
    ) {
      let recorded: Recorded | null;

      try {
        recorded = await recordAnswer($, answerRun, null, answer);
      } catch (error) {
        // The answer is half recorded: the run ends and the original goes
        // back to the box; the `.catch` below sends this prompt on.
        void safely(() => endRun($, answerRun, "failed"));
        throw error;
      }

      if (recorded !== null) {
        if (recorded.isLast) {
          void orFail($, answerRun, () => toWriting($, settings, answerRun));
        }

        void safely(() => clearDropped($, e.text));

        return { drop: answerNoted(recorded.number, recorded.total) };
      }
    }

    const isCandidate =
      isTyped &&
      e.turnId === undefined &&
      (e.attachments === undefined || e.attachments.length === 0) &&
      activeRun === null &&
      e.text.trim().length >= settings.minLength &&
      e.text.trim().length <= MAX_LENGTH &&
      !looksPasted(e.text) &&
      !hasStructure(withoutPasteTags(e.text));

    if (!isCandidate) {
      if (isTyped) {
        void safely(() => dropReplaced($));
      }

      return next(e);
    }

    // Decided here: should this throw, the `.catch` below sends the prompt.
    if (!(await startRun($, settings, e.text))) {
      return next(e);
    }

    void safely(() => clearDropped($, e.text));

    return { drop: TEXT_DROP };
  }).catch(($, e, next) => {
    // The prompt is sent after all: a run started for it must not bring a
    // brief later as well.
    if (activeRun !== null && original === e.text) {
      abandonRun(activeRun);
      void safely(() => resetState($));
    }

    return next(e);
  });

  on("command.run", { command: COMMAND }, async ($, e) => {
    const text = withoutPasteTags(e.args).trim();

    if (text === "") {
      return { text: TEXT_USAGE, isTextDisplayOnly: true };
    }

    if (text.length > MAX_LENGTH) {
      // The command took the text out of the box: it goes back, marked.
      void safely(async () => {
        if (!(await fillBox($, text, true))) {
          await holdText($, withMarker(text));
        }
      });

      return { text: TEXT_TOO_LONG, isTextDisplayOnly: true };
    }

    const isStarted = await startRun($, settings, text, true);

    return {
      text: isStarted ? TEXT_STARTED : TEXT_BUSY,
      isTextDisplayOnly: true,
    };
  }).catch(() => ({
    text: TEXT_NOT_STARTED,
    isTextDisplayOnly: true as const,
  }));

  on("ui.render", { component: "AbovePrompt" }, async ($, e, next) => {
    const step: Step = await read($, stepAtom);

    const kept = replaced;

    // `ready` without its original (a reload) has nothing left to offer.
    if (
      step === "idle" ||
      (step === "ready" && kept === null) ||
      e.props.hasSurvey
    ) {
      return next(e);
    }

    const { Box, Button, Text } = $.ui.resolve(e);
    const columns = e.props.bodyColumns;
    // The run this drawing belongs to: a press acts on it alone.
    const run = activeRun;

    const lead = (text: string, color = ACCENT) => (
      <Box flexShrink={1}>
        <Text color={color} wrap="truncate-end">
          {text}
        </Text>
      </Box>
    );
    const button = (key: string, label: string, onPress: () => void) => (
      <Box flexShrink={0} marginLeft={1}>
        <Button key={key} label={label} onPress={onPress} />
      </Box>
    );
    const cancelButton = button(
      "cancel",
      "Cancel",
      () => void safely(() => cancel($, run)),
    );
    const closeButton = button(
      "close",
      "Close",
      () => void safely(() => cancel($, null)),
    );

    if (step === "ready") {
      return (
        <Box flexDirection="row" width={columns}>
          {lead(kept?.isTidy === true ? TEXT_TIDY_ROW : TEXT_BRIEF_ROW)}
          {button(
            "original",
            "Put original back",
            () => void safely(() => putOriginalBack($)),
          )}
          {closeButton}
        </Box>
      );
    }

    if (step === "held") {
      return (
        <Box flexDirection="column" width={columns}>
          <Box flexDirection="row">
            {lead(TEXT_HELD)}
            {closeButton}
          </Box>
          <Text>{heldText ?? ""}</Text>
        </Box>
      );
    }

    if (run === null) {
      // The state outlived the run (a reload): only a way out is left.
      return (
        <Box flexDirection="row" width={columns}>
          {lead(TEXT_LOST, DANGER)}
          {closeButton}
        </Box>
      );
    }

    if (step === "asking") {
      const questions = await read($, questionsAtom);
      const index = await read($, indexAtom);
      const question = questions[index];

      if (question !== undefined) {
        return (
          // Framed in the accent, the question bold on its own line: it is
          // waiting on the person, so it has to stand out from other rows.
          <Box
            flexDirection="column"
            width={columns}
            borderStyle="round"
            borderColor={ACCENT}
            paddingX={1}
          >
            <Text color={ACCENT}>
              {`◇ prompt-shaper · question ${index + 1} of ${questions.length}`}
            </Text>
            <Text bold>
              {question}
            </Text>
            <Text dimColor wrap="truncate-end">
              {TEXT_ANSWER_HINT}
            </Text>
            <Box flexDirection="row">
              {button(
                "skip",
                "Skip",
                () =>
                  void orFail($, run, () =>
                    answerQuestion($, settings, run, index, null),
                  ),
              )}
              {button(
                "skip-all",
                "Skip all",
                () =>
                  void orFail($, run, () =>
                    answerQuestion($, settings, run, index, null, true),
                  ),
              )}
              {cancelButton}
            </Box>
          </Box>
        );
      }
    }

    let busy = TEXT_READING;

    if (step === "writing") {
      const isTidy = isTidyRun(
        await read($, questionsAtom),
        await read($, answersAtom),
      );
      busy = isTidy ? TEXT_TIDYING : TEXT_WRITING;
    }

    return (
      <Box flexDirection="row" width={columns}>
        {lead(busy)}
        {cancelButton}
      </Box>
    );
  });
};
