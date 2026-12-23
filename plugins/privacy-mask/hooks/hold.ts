import type { TurnStepChunk } from "claude-code";

/**
 * Holds each block of text until it is whole and passes it on in one piece.
 *
 * Whatever is passed on shows in the terminal's live preview, unmasked, until
 * the engine has the end of the block. No hook can mask that preview, so the
 * time in between is kept as short as can be: one piece of text, then all
 * that came with it. The text itself is never changed.
 *
 * An engine item may be a ping between two pieces of a block, so it waits with
 * them and does not end the block; anything else does. `isHolding` is asked at
 * every chunk: once false, what was held goes out at once.
 */
export async function* holdText(
  chunks: AsyncIterable<TurnStepChunk>,
  isHolding: () => boolean,
): AsyncGenerator<TurnStepChunk, void> {
  let block: number | null = null;
  let text = "";
  let waiting: TurnStepChunk[] = [];

  const release = (): TurnStepChunk[] => {
    const released: TurnStepChunk[] =
      block === null ? [] : [{ kind: "text", index: block, text }, ...waiting];
    block = null;
    text = "";
    waiting = [];

    return released;
  };

  for await (const chunk of chunks) {
    const isSameBlock =
      block !== null &&
      (chunk.kind === "engine" ||
        (chunk.kind === "text" && chunk.index === block));

    if (!isSameBlock || !isHolding()) {
      yield* release();
    }

    if (chunk.kind === "text" && isHolding()) {
      block = chunk.index;
      text += chunk.text;
    } else if (block !== null) {
      waiting.push(chunk);
    } else {
      yield chunk;
    }
  }

  yield* release();
}
