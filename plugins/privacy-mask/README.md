# privacy-mask

Hides personal details and secrets on screen while you record or share your screen. With
masking on, matching text in the transcript is drawn as a bar (`██████`), always the same
length, so the bar gives away nothing about what it covers.

Masking changes only what is drawn. Claude still reads the real text, and nothing about what is
sent to Anthropic changes.

## Install

```bash
claude plugin marketplace add MrRoco/claude-qol
claude plugin install privacy-mask@qol
```

## Use

- `/mask` switches masking on or off; `/mask on` and `/mask off` set it, whatever it was. While
  it is on, the label `masked` shows at the right of the prompt footer, so you can check it
  before you start recording.
- While masking is on, Claude's answers do not stream live: each block of text appears at once
  when it is whole. If you interrupt Claude, the part not shown yet may be missing on screen.
- **Before you record, also turn on Reduce motion in `/config`.** When a block is whole, Claude
  Code can show it for a moment as a live preview, before the masked text takes its place. A mod
  cannot mask that preview. With Reduce motion on, there is no preview.
- The switch stays as it is until you use `/mask` again, also after `/clear` or a reload of the
  mod. Only when a `/clear` and a reload of the mod both happen can it fall back to off; the
  missing `masked` label shows that.
- Add names to hide (clients, colleagues) in the mod's settings under **Names to mask**, one
  name per entry. Names are matched as whole words in any case; names of one character are
  ignored.

## What is masked

- Email addresses
- Phone numbers: Dutch (`06-12345678`, `06 - 12345678`, `020 123 4567`, `(020) 123 4567`) and
  international (`+31 6 …`, `0031 6 …`), 9 digits or more
- Money amounts with a currency sign, code or the word euro (`€ 1.234,56`, `$99.95`,
  `1,234 EUR`, `15k euro`)
- IBANs that pass the bank check digits, in any case, also with dots or dashes between the groups
- Dutch BSN numbers that pass the 11-check
- A Dutch postcode followed by a house number (`1234 AB 12`, `1234ab 12`); a postcode alone stays visible
- A street and house number in front of a postcode (`Dorpsstraat 12, 1234 AB`)
- Secrets by their form: keys of common services (such as `sk-`, `ghp_`, `github_pat_`, `xoxb-`,
  `AKIA`, `glpat-`, `npm_`, `pat-eu1-`), Slack webhook URLs, JWTs, private key blocks,
  `Bearer` and `Basic` headers, and passwords in URLs (`mysql://user:…@host`), `mysql -p…` and
  `curl -u user:…`
- Secrets by their name: the value of `NAME=value`, `"name": "value"`, `'name' => 'value'`,
  `define('NAME', 'value')`, `--name value`, `<name>value</name>` or a YAML line `name: value`,
  where the name says it is a password, token, secret, credential, `wachtwoord` or a key of
  something (`api_key`, `stripeKey`). After a less clear name (`KEY`, `tokens`, `token_name`)
  only a value that looks like a key is hidden. Inside a sentence, a Markdown label or a table, a value
  after `password:` is hidden too, and one after `token:` when it looks like a token. In tool calls,
  a field with such a name is hidden whole.
- The names from your list

Masking errs on the side of hiding: a shell variable such as `$1` or a nine-digit order number
that happens to pass the 11-check can be masked too. When a quote around a secret is never closed,
the rest of the line is hidden.

It covers your messages, Claude's answers, tool calls and their output (also of a failed call),
slash command output, notices under the logo, subagent rows, the status line and the spinner
text. A failed call shows as a plain row (`Bash(…)` with the masked error), because Claude Code
would draw the real error itself. Folded tool groups are unfolded
while masking is on, because their summary line cannot be masked.

## What is not covered

Masking is a screen aid, not a guarantee. These still show the real text:

- The prompt box while you type
- Permission dialogs and questions Claude asks you in a dialog
- Rows, panes and toasts from other mods
- Thinking
- A password in a plain sentence (`the password is …`), and an email address or name written
  another way (`jan [at] example.nl`, `JansenBakkerij`)
- `/export` and anything outside the screen (logs, SDK output)
- Rows already printed in the terminal's scrollback before you switched masking on
- A teammate's message drawn as several blocks or with a summary line
- A subagent's name in its row (only the row's label and body are masked)
- Values under `base64` keys in tool output (image data)

**Always check a recording before you share it.**

If masking a row fails while masking is on, the row shows `█ masked content could not be drawn`
instead of its content.

## Privacy

The mod keeps one value: whether masking is on. It stores no transcript text, writes nothing to
disk, logs or the network. Your names list lives in your Claude Code settings.

## License

MIT
