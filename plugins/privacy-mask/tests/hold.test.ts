// Unit tests of the text holding: which chunk goes out after which came in.
import { expect, test } from "claude-code/testing";
import type { TurnStepChunk } from "claude-code";

import { holdText } from "../hooks/hold";

const text = (index: number, value: string): TurnStepChunk => ({
  kind: "text",
  index,
  text: value,
});
// The engine's own items (a ping, a block's start or end) are opaque.
const engine = (ref: number): TurnStepChunk => ({ kind: "engine", ref });

/** Runs the chunks through; per chunk, how many had come in when it went out. */
const run = async (
  chunks: TurnStepChunk[],
  isHolding: (sent: number) => boolean = () => true,
) => {
  let sent = 0;

  async function* source() {
    for (const chunk of chunks) {
      sent += 1;
      yield chunk;
    }
  }

  const out: TurnStepChunk[] = [];
  const after: number[] = [];

  for await (const chunk of holdText(source(), () => isHolding(sent))) {
    out.push(chunk);
    after.push(sent);
  }

  return { out, after };
};

test("a block goes out only once the next one starts, in order", async () => {
  const chunks = [engine(1), text(0, "a"), text(0, "b"), text(1, "c")];
  const { out, after } = await run(chunks);

  expect(out).toEqual(chunks);
  expect(after).toEqual([1, 4, 4, 4]);
});

test("an engine item between two pieces does not let the first go", async () => {
  const chunks = [text(0, "a"), engine(1), text(0, "b"), engine(2)];
  const { out, after } = await run(chunks);

  expect(out).toEqual(chunks);
  expect(after).toEqual([4, 4, 4, 4]);
});

test("nothing is held while off, and what was held goes once switched off", async () => {
  const chunks = [text(0, "a"), engine(1), text(0, "b")];

  expect((await run(chunks, () => false)).after).toEqual([1, 2, 3]);
  expect((await run(chunks, (sent) => sent < 3)).after).toEqual([3, 3, 3]);
  expect((await run(chunks, (sent) => sent >= 2)).after).toEqual([1, 2, 3]);
});
