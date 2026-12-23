import type { TurnStepChunk } from "claude-code";

/**
 * Passes a response's chunks on unchanged and in order, but holds each block
 * of text until it is whole, so no half-drawn answer shows on screen.
 *
 * An engine item may be a ping between two pieces of a block, so it is held
 * with them and does not end the block; anything else does. `isHolding` is
 * asked at every chunk: once false, what was held goes out at once.
 */
export async function* holdText(
  chunks: AsyncIterable<TurnStepChunk>,
  isHolding: () => boolean,
): AsyncGenerator<TurnStepChunk, void> {
  let held: TurnStepChunk[] = [];
  let block: number | null = null;

  for await (const chunk of chunks) {
    const isSameBlock =
      block !== null &&
      (chunk.kind === "engine" ||
        (chunk.kind === "text" && chunk.index === block));

    if (!isSameBlock || !isHolding()) {
      yield* held;
      held = [];
      block = null;
    }

    if (chunk.kind === "text" && isHolding()) {
      block = chunk.index;
    }

    if (block === null) {
      yield chunk;
    } else {
      held.push(chunk);
    }
  }

  yield* held;
}
