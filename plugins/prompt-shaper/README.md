# prompt-shaper

Turns a long, loose prompt into a clear brief before it reaches Claude.

- **Held before sending.** When you type a prompt of 400 characters or more (a setting) and
  press Enter, it is not sent. A row above the prompt says `◇ prompt-shaper · reading your
prompt…`.
- **A good prompt is left alone.** Typed or pasted, a prompt that already has headings, labels
  (`Goal: …`) or a list is sent at once. Any other long prompt is first read by a small side
  request; when it is clear as it is, it is sent exactly as you entered it, a second or two
  later, with no questions and no brief. One with an `@file` mention goes back in the box for
  you to press Enter, because only a prompt sent from the box gets its files attached.
- **A few questions.** A small side request, separate from the chat, reads the prompt and looks
  for at most three things that are missing, unclear or contradict each other. Each question
  shows in the row. Answer it in the normal prompt box and press Enter: the answer stays with
  prompt-shaper (the chat shows `prompt-shaper noted answer 1 of 3.`) and the next question
  follows. Use **Skip** for one question or **Skip all** for the rest. If nothing important is
  missing, there are no questions. While a question is open, start a prompt with `>>` to send
  Claude a message instead; slash commands and prompts with images pass as usual.
- **A brief in the prompt box.** A second side request rewrites the prompt into a brief with
  the sections `## Task`, `## Context`, `## Constraints` and `## Done when`, in the language you
  wrote in, using your answers. It lands in the prompt box for you to read, edit and send
  yourself. If you typed something in the box meanwhile, the brief is added below it.
- **Your original is one press away.** While the brief is in the box, the row offers
  **Put original back**, which swaps the brief for the prompt you typed. If you edited the brief,
  the original is added below it. The row goes away when you send a prompt or press **Close**.
- **Skipped everything? Only tidied.** When questions were asked and none was answered, there
  is nothing to build a brief on. The second request then only makes your text easier to read
  (order, grammar, short paragraphs or a list), in your language, with no sections and nothing
  added. Should the model answer your text instead of tidying it, your own text goes back in the
  box, ready to send.
- **Cancel sends your prompt as is.** **Cancel** (at any step) sends your original prompt
  exactly as you entered it, without shaping. Should that send be refused, the prompt goes back
  in the box with `>>` in front, so Enter sends it unchanged. A prompt with an `@file` mention
  also goes back in the box that way, because only a prompt sent from the box gets its files
  attached.
- **Your text is never lost.** A failed request or a `/clear` puts your original prompt back in
  the box. If the box cannot take the text, the row shows it instead, with **Close**.

The mod sends a prompt on its own only when it is clear already or when you press **Cancel**, and
then only your own original text. A brief is never sent for you: you always press Enter on it.

## Install

```bash
claude plugin marketplace add MrRoco/claude-qol
claude plugin install prompt-shaper@qol
```

## Use

- **Send as is:** start a prompt with `>>` to skip shaping. The marker (with the space around it)
  is removed, the rest is sent unchanged, however long.
- **Sending the brief:** the brief lands in the prompt box with `>>` in front, so sending it
  does not shape it again. Remove the marker to have it shaped once more.
- **On demand:** `/shape <your prompt>` shapes any text, also a short or a clear one. Without text it shows
  how to use it; while a prompt is being shaped it says it is busy.
- Only prompts you type (or paste) in the prompt box while Claude is idle are caught. Slash
  commands, prompts with images or files, prompts queued while Claude works, and prompts from
  other sources (task notifications, other mods, `claude -p`) pass untouched.
- A prompt that is mostly a pasted log, stack trace or code passes untouched too, and so does
  one of more than 8,000 characters. `/shape` with a text that long puts it back in the box.

## Settings

In Claude Code's config menu, or under `pluginConfigs` for `prompt-shaper` in your settings:

| Setting                         | Option      | Default | Notes                                         |
| ------------------------------- | ----------- | ------- | --------------------------------------------- |
| Catch prompts from (characters) | `minLength` | 400     | Below 100, or not a number, falls back to 400 |
| Model for shaping               | `model`     | `haiku` | `haiku` or `sonnet`                           |

## Cost

Each caught prompt makes two small requests on the chosen model (one to read it, one for the
brief or the tidied text); a prompt that is clear already makes only the first. On `haiku` that is well under one
cent per prompt; `sonnet` costs more. The requests are billed to the same account as your chat
and show in `/usage` as mod model calls.

## Privacy

- Your prompt, your answers and the name of the project folder (not its path or files) are sent
  to Anthropic in those two requests: the same provider your chat already uses. If your prompt
  holds client data, it goes where your chat messages go anyway.
- The prompt is kept only in the running mod's memory until you send a prompt after the brief,
  close the row, or the run ends. Nothing is written to disk, logged or stored; the toasts are fixed texts.

## Limits

- A long prompt takes longer: writing the brief may take up to a minute or so near the
  8,000-character limit.
- Whether a prompt is a pasted log or code is a guess from its lines. If it guesses wrong, use
  `/shape` to shape it anyway, or `>>` to skip shaping.
- Reloading the mod while a prompt is being shaped loses that run: the row then says so and
  offers **Close**. Your prompt may need to be typed again.
- Claude Code keeps a held prompt (or an answer) in the prompt box. prompt-shaper empties the
  box once the text shows up there, within about a second, so you can type the answer. If you
  start typing before that, your text is left alone.
