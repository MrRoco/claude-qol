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

test("a block goes out in one piece once the next one starts", async () => {
  const { out, after } = await run([
    engine(1),
    text(0, "a"),
    text(0, "b"),
    text(1, "c"),
  ]);

  expect(out).toEqual([engine(1), text(0, "ab"), text(1, "c")]);
  expect(after).toEqual([1, 4, 4]);
});

test("an engine item between two pieces waits and follows the text", async () => {
  const { out, after } = await run([
    text(0, "a"),
    engine(1),
    text(0, "b"),
    engine(2),
  ]);

  expect(out).toEqual([text(0, "ab"), engine(1), engine(2)]);
  expect(after).toEqual([4, 4, 4]);
});

test("nothing is held while off, and what was held goes once switched off", async () => {
  const chunks = [text(0, "a"), engine(1), text(0, "b")];

  const off = await run(chunks, () => false);
  expect(off.out).toEqual(chunks);
  expect(off.after).toEqual([1, 2, 3]);

  const switchedOff = await run(chunks, (sent) => sent < 3);
  expect(switchedOff.out).toEqual(chunks);
  expect(switchedOff.after).toEqual([3, 3, 3]);

  const switchedOn = await run(chunks, (sent) => sent >= 2);
  expect(switchedOn.out).toEqual(chunks);
  expect(switchedOn.after).toEqual([1, 2, 3]);
});
