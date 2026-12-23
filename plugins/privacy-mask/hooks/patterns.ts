// The masking rules of privacy-mask: pure functions, no engine calls, so they
// are unit-tested on their own. Every match becomes the same fixed bar, so the
// bar's length never hints at the length of what it hides.

export const BAR = "██████";

/** Turns a text into its masked drawing. */
export type Masker = (text: string) => string;

const MIN_NAME_LENGTH = 2;

// Secrets come first: a key's value may hold an email or digits that a later
// rule would only partly cover.
const SECRET_PREFIX =
  /(?<![\w-])(?:[sr]k_live_|[sr]k_test_|sk-|whsec_|gh[pousr]_|github_pat_|xox[a-z]-|xapp-|glpat-|pat-(?:na|eu)\d-|ATATT|ATCTT)[A-Za-z0-9_=-]{8,}/g;
// Longer and without `_`, so npm's own `npm_config_…` variables are left.
const NPM_TOKEN = /(?<![\w-])npm_[A-Za-z0-9]{30,}/g;
const SENDGRID_KEY = /(?<![\w-])SG\.[\w-]{16,}\.[\w-]{16,}/g;
const SLACK_WEBHOOK = /(hooks\.slack\.com\/[a-z]{1,20}\/)[\w/-]+/g;
const AWS_KEY = /(?<![A-Za-z0-9])A[KS]IA[0-9A-Z]{16}(?![A-Za-z0-9])/g;
const GOOGLE_KEY = /(?<![\w-])AIza[0-9A-Za-z_-]{20,}/g;
// Any case; a token of 8 or more characters keeps prose ("bearer of") out.
const BEARER = /(\bbearer\s+)[A-Za-z0-9._~+/-]{8,}=*/gi;
const AUTH_HEADER =
  /(\bauthorization["']?\s{0,8}[:=]\s{0,8}["']?(?:basic|token)\s{1,8})[^\s"']+/gi;
// A JWT's header is base64url JSON, so it opens with `eyJ` (`{"`); requiring
// that keeps dotted names such as `example.config.json` out.
const JWT =
  /(?<![\w-])eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g;

// A private key, to its end line or, when that is cut off, to the text's end.
// The line break after the first line (also an escaped one) keeps prose out.
const KEY_BLOCK =
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----(?=\s|\\[nr])(?:[\s\S]*?-----END [A-Z ]{0,40}PRIVATE KEY-----|[\s\S]*$)/g;
// One line of such a block alone, as a diff or a numbered listing draws it.
// Both letter cases are required, so a checksum in hex is left.
const KEY_LINE =
  /^([ \t]{0,40}(?:\d{1,6}[:→|\t-])?[ \t+-]{0,8})(?=[^\n]{0,80}[a-z])(?=[^\n]{0,80}[A-Z])[A-Za-z0-9+/]{60,}={0,2}$/gm;

// `scheme://user:`, after which a password may stand: see `maskUrlPasswords`.
const URL_USER = /\b([a-z][a-z0-9+.-]{1,20}):\/\/[^\s:@/"'<>]*:/gi;
const URL_END = /[\s"'<>]|$/g;
// `http://localhost:8080/…`: a port, not a password. Before `?` or `#` it may
// be either, so it is masked.
const WEB_PORT = /^\d{1,5}(?:\/|$)/;
// One word as a shell reads it: quotes, escapes and all. A quote that is never
// closed takes the rest of the line. Escaped quotes may be the quotes of a
// command inside another: `ssh host "curl -u \\"user:a b\\""`.
const SHELL_WORD = [
  // An escaped quote that opens the value and never closes.
  `(?:(?:[^\\s"'\\\\:]*:)?\\\\+(?:"(?![^\\n]*?\\\\")|'(?![^\\n]*?\\\\'))[^\\n]*|`,
  "(?:",
  // An even number of backslashes: the quote after them is a real one.
  `(?<!\\\\)(?:\\\\\\\\)+(?=["'])|`,
  `\\\\+"[^\\n]*?\\\\"|\\\\+'[^\\n]*?\\\\'|`,
  `"(?:[^"\\\\]|\\\\[\\s\\S])*"|'[^']*'|`,
  // Several backslashes: an escape inside a quoted command.
  `\\\\+[\\s\\S]|["'][^\\n]*|[^\\s"'\\\\]`,
  ")+)",
].join("");
// `mysql -pSecret`: the password is written against the flag.
const MYSQL = /\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump)(?=[ \t])/g;
const MYSQL_FLAG = new RegExp(`((?<=\\s)-p)${SHELL_WORD}`, "g");
// `curl -u user:secret`, also `-sSu` and `--user=`.
const CURL = /\bcurl(?=[ \t])/g;
const CURL_FLAG = new RegExp(
  `((?<=\\s)(?:-[A-Za-z]{0,16}?u|--user)(?:[\\s=]|\\\\\\n){0,8})${SHELL_WORD}`,
  "g",
);
// The rest of a command: to the end of the line, past any line break in quotes
// or after a backslash. Not cut at `;`, `|` or `&`: those may be quoted.
const COMMAND_REST =
  /(?:"(?:[^"\\]|\\[\s\S])*"|'[^']*'|\\[\s\S]|[^\n\\])*/y;

// Finds a name that may mark a secret; `isSecretName` then decides on it.
const SECRET_WORD =
  "(?:key|token|secret|pass|pwd|credential|wachtwoord)";
// The parts of a name around the secret word are bounded: unbounded, a long
// run such as `keykeykey…` makes the engine retry every split (quadratic).
const SECRET_STEM = new RegExp(SECRET_WORD);
const NAME_PART = "[\\w.-]{0,64}";
const NAME = `${NAME_PART}${SECRET_WORD}${NAME_PART}`;
const QUOTED_NAME = `[^"'\\\\\\n]{0,64}${SECRET_WORD}[^"'\\\\\\n]{0,64}`;
// Three groups: a value in double quotes, in single quotes (escaped quotes
// inside belong to it), or bare.
const QUOTED_VALUE = `"((?:[^"\\\\\\n]|\\\\.)*)"|'((?:[^'\\\\\\n]|\\\\.)*)'`;

// `"api_key": "value"`, PHP's `'password' => 'value'` and
// `$config['password'] = 'value'`. Bare only when it starts with a digit:
// anything else there is code.
const QUOTED_NAME_SECRET = new RegExp(
  `((["'])(${QUOTED_NAME})\\2\\]?\\s{0,20}(?:=>|:|=(?!=))\\s{0,20})(?:${QUOTED_VALUE}|(\\d[\\w.-]*))`,
  "gi",
);
// The same JSON inside a quoted string: `{\"password\":\"value\"}`.
const ESCAPED_JSON_SECRET = new RegExp(
  `(\\\\"(${QUOTED_NAME})\\\\"\\s{0,20}:\\s{0,20}\\\\")([^"\\\\\\n]+)(?=\\\\")`,
  "gi",
);
// `define('DB_PASSWORD', 'value')` and `env('DB_PASSWORD', 'default')`.
const CALL_SECRET = new RegExp(
  `(\\b(?:define|env)\\(\\s{0,20}(["'])(${QUOTED_NAME})\\2\\s{0,20},\\s{0,20})(?:${QUOTED_VALUE}|(\\d[\\w.-]*))`,
  "gi",
);
// `{ user: 'app', password: 'value' }`: an unquoted name inside braces.
const INLINE_SECRET = new RegExp(
  `((?<=[{,][ \\t]{0,8})(${NAME})[ \\t]{0,8}:[ \\t]{0,8})(?:${QUOTED_VALUE})`,
  "gi",
);
// `API_KEY=value`, `password = 'two words'`, `?token=abc&x=1`, up to the
// value: `wordEnd` reads that. `==` is a comparison and `=>` an arrow in code,
// not an assignment: both are left.
const ASSIGNED_NAME = new RegExp(
  `(?<![\\w.-])(${NAME})\\s{0,20}=(?![=>])\\s{0,20}`,
  "gi",
);
// `--password value`.
const FLAG_NAME = new RegExp(
  `(?<![\\w-])--(${NAME})[ \\t]{1,8}(?![|;&-])`,
  "gi",
);
// YAML-style `api_key: value`, only at the start of a line, so prose such as
// "Key: the plan" mid-sentence is left. In front may stand an indent, a list
// dash, a diff mark, or the file name and line number a search prints.
const YAML_SECRET = new RegExp(
  `^((?:[\\w./-]{1,200}:(?:\\d{1,6}:)?)?[ \\t]{0,40}(?:\\d{1,6}[:→|\\t-])?[ \\t+-]{0,40}(${NAME})[ \\t]*:[ \\t]+)(?:"((?:[^"\\\\\\n]|\\\\.)*)"|'([^'\\n]*)'|(["'][^\\n]*|[^\\s#](?:[^\\n#]|(?<=\\S)#)*?))(?=[ \\t]*$|[ \\t]+#)`,
  "gim",
);
// `…, password: value` inside a line, also as a Markdown label
// (`**Password:** value`). Closing marks after the value are kept.
const LABELLED_SECRET = new RegExp(
  `((?<![\\w.-])(${NAME})[*_]{0,2}:[*_]{0,2}[ \\t]{1,8})(?:(["'\`])((?:\\\\.|(?!\\3)[^\\n])*)|([^\\s"'\`█]+))`,
  "gi",
);
// `| Password | value |`
const TABLE_SECRET = new RegExp(
  `((?<=\\|[ \\t*_\`"']{0,40})(${NAME})[ \\t*_\`"']{0,8}\\|[ \\t]{0,40})([^|\\s][^|\\n]{0,400}?)(?=[ \\t]{0,40}\\|)`,
  "gi",
);
const CLOSING_MARKS = /[,;:.)\]}*_]+$/;
// In prose a password is always one; `token: …` only when the value looks it.
const PASSWORD_NAME = /(?:passw(?:or)?d|passphrase|passcode|wachtwoord|pwd)$/i;
const LOOKS_SECRET = /^(?=.*\d).{8,}$/;
// For a name that only may mark a secret: one run of letters and digits, and
// no ticket number such as `SUPPORT-123`.
const LOOKS_RANDOM =
  /^(?![A-Z]{2,10}-\d+$)(?=.*\d)(?=.*[A-Za-z])[\w.+/=~-]{8,}[;,]?$/;
const XML_SECRET = new RegExp(
  `(<(${NAME})(?:\\s[^<>\\n]{0,200})?>)([^<\\n]+)(?=</)`,
  "gi",
);
// A type or an empty value where the secret would stand: code, not a secret.
const NO_VALUE =
  /^(?:string|number|boolean|any|unknown|null|undefined|true|false|none)\b[;,]?$/i;

// The parts of a name: `dbPassword`, `API_KEY` and `x-api-key` each split.
const NAME_WORDS = /[A-Z]+(?=[A-Z][a-z])|[A-Z]?[a-z]+|[A-Z]+|\d+/g;
// Anywhere in a word, for names written as one: `dbpassword`, `secretvalue`.
const SECRET_NAME_WORD =
  /password|passwd|passphrase|passcode|wachtwoord|secret|pwd|credential|apikey|token$|(?:key|pass)$/;
// Words that hold `key`, `token` or `pass` and have nothing to do with one.
const HARMLESS_WORD =
  /^(?:monkey|donkey|turkey|hockey|jockey|whiskey|hotkey|keyword|keywords|keyboard|keyboards|keyframe|keyframes|compass|bypass|trespass|passed|passes|passing|passive|passage|passenger|passengers)$/;
// `key` alone, or one of these, names a place in data or code, not a secret.
const PLAIN_KEYS = new Set([
  "primary",
  "foreign",
  "unique",
  "sort",
  "cache",
  "partition",
  "index",
  "row",
  "column",
  "object",
  "group",
  "order",
  "react",
  "issue",
  "ticket",
  "translation",
  "lang",
  "hot",
  "public",
]);
// A name that ends in one of these says something about the secret.
const ABOUT_SECRET = new Set([
  "count",
  "limit",
  "type",
  "usage",
  "budget",
  "length",
  "size",
  "name",
  "ttl",
  "expires",
  "expiry",
  "expiration",
]);

const EMAIL =
  /(?<![\w.%+-])[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}(?![\w-])/g;

// Separators people write inside numbers, a non-breaking space among them.
const SPACE = "[ \\u00a0\\u202f]";

// Greedy on purpose: the callback trims back to the longest part that passes
// the mod-97 check, so a word written after an IBAN does not hide it.
const IBAN_CANDIDATE = new RegExp(
  `(?<![A-Za-z0-9])[A-Za-z]{2}\\d{2}(?:${SPACE}?[A-Za-z0-9]){11,30}(?![A-Za-z0-9])`,
  "g",
);
// With dots or dashes only in its groups of four, so a UUID is no candidate.
const IBAN_GROUPED =
  /(?<![\w.-])[A-Z]{2}\d{2}([.-])[A-Z0-9]{4}(?:\1[A-Z0-9]{4}){1,6}(?:\1[A-Z0-9]{1,3})?(?![\w-])/g;
const IBAN_MIN_LENGTH = 15;

// Postcode plus house number; a postcode alone is not personal enough to hide.
// Letters in any case when written against the digits (`1234ab 12`); with a
// space between, capitals only, so prose such as `in 2024 is 12` is left.
const POSTCODE_NUMBER =
  /(?<![\w])[1-9]\d{3}(?:[A-Za-z]{2}| [A-Z]{2})\s+\d{1,5}(?:[ -]?[A-Za-z](?![A-Za-z])|-\d{1,4})?(?![\w])/g;

// `Dorpsstraat 12, 1234 AB`: the street's name (up to five words, the first
// with a capital), the number and the postcode.
const STREET_POSTCODE =
  /(?<![\p{L}\p{N}])\p{Lu}[\p{L}.'’-]{1,40}(?: [\p{L}.'’-]{1,40}){0,4} \d{1,5}(?:[ -]?[A-Za-z]{1,2}|-\d{1,4})?(?:,\s{0,4}|\s{1,4})[1-9]\d{3} ?[A-Z]{2}(?![\p{L}\p{N}])/gu;

// Nine digits, with spaces or dots between groups, or dashes in the usual
// places; checked with the 11-check.
const BSN_CANDIDATE = new RegExp(
  `(?<![\\d.,]|\\d-)(?:\\d(?:(?:${SPACE}|\\.)?\\d){8}|\\d{4}-\\d{2}-\\d{3}|\\d{3}-\\d{3}-\\d{3})(?!(?:${SPACE}|[.,-])?\\d)`,
  "g",
);

// Between two digits of a phone number: a space, a mark, or both.
const PHONE_GAP = `(?:${SPACE}?[-./\\u2010-\\u2013]${SPACE}?|${SPACE})?`;
// Not in the middle of a longer number or of a commit hash.
const PHONE_END = "(?!\\d|[0-9a-fA-F]{6})";
// `+31 6 …` and the `0031 6 …` dialling form; a slash starts the next number.
const PHONE_INTERNATIONAL = new RegExp(
  `(?<![\\w+])(?:\\+|00)\\d{1,3}(?:(?!/)${PHONE_GAP}\\(?\\d\\)?){7,13}${PHONE_END}`,
  "g",
);
// `06-12345678`, `06 - 12345678`, `020 123 4567` and `(020) 123 4567`.
const PHONE_DUTCH = new RegExp(
  `(?<![\\w+.,(])\\(?0(?:${PHONE_GAP}\\)?${PHONE_GAP}\\d){9}${PHONE_END}`,
  "g",
);
// `01-02-2026 10:30` has ten digits too.
const DATE_START = /^\d{1,2}([-./ ])\d{1,2}\1(?:19|20)\d{2}(?!\d)/;
// `01-02 1030` with the year before it.
const YEAR_BEFORE = /(?:19|20)\d{2}[-./]$/;
const UUID =
  /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const UUID_LENGTH = 36;
const MIN_PHONE_DIGITS = 9;

const AMOUNT =
  "\\d(?:[\\d.,]*\\d)?(?:,-)?(?:\\s?(?:k|K|mln|miljoen|mld|miljard)(?![A-Za-z]))?";
const MONEY_BEFORE = new RegExp(
  `(?:[€$£]|(?<![A-Za-z])(?:EUR|USD)(?![A-Za-z]))\\s?-?${AMOUNT}`,
  "g",
);
const MONEY_AFTER = new RegExp(
  `(?<![\\w.,])${AMOUNT}\\s?(?:€|(?:EUR|USD|[Ee]uro)(?![A-Za-z]))`,
  "g",
);

const digitsOf = (text: string): string => text.replace(/\D/g, "");

/** The Dutch 11-check: 9a + 8b + ... + 2h - 1i is a multiple of 11. */
export const isValidBsn = (text: string): boolean => {
  const digits = digitsOf(text);

  if (digits.length !== 9 || /^0+$/.test(digits)) {
    return false;
  }

  let sum = 0;

  for (let i = 0; i < 8; i++) {
    sum += Number(digits[i]) * (9 - i);
  }
  sum -= Number(digits[8]);

  return sum % 11 === 0;
};

/** The IBAN mod-97 check, on the text without its separators. */
export const isValidIban = (text: string): boolean => {
  const compact = text.replace(/[ \u00a0\u202f.-]/g, "").toUpperCase();

  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact)) {
    return false;
  }

  const moved = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;

  // Digit by digit, so the number never outgrows a float.
  for (const char of moved) {
    const value = char >= "A" ? String(char.charCodeAt(0) - 55) : char;

    for (const digit of value) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }

  return remainder === 1;
};

/** The longest start of an IBAN candidate that passes mod-97, or undefined. */
const validIbanPrefix = (candidate: string): string | undefined => {
  for (let end = candidate.length; end >= IBAN_MIN_LENGTH; end--) {
    const isAtBoundary = end === candidate.length ||
      !/[A-Za-z0-9]/.test(candidate[end] ?? "");
    const prefix = candidate.slice(0, end);

    if (isAtBoundary && isValidIban(prefix)) {
      return prefix;
    }
  }

  return undefined;
};

const maskIbans = (text: string): string => {
  const maskValid = (candidate: string): string => {
    const iban = validIbanPrefix(candidate);

    return iban === undefined ? candidate : BAR + candidate.slice(iban.length);
  };

  return text
    .replace(IBAN_CANDIDATE, maskValid)
    .replace(IBAN_GROUPED, maskValid);
};

/** Whether a match starts inside a UUID, rather than near or before one. */
const isInUuid = (offset: number, whole: string): boolean => {
  const from = Math.max(0, offset - UUID_LENGTH);
  const start = offset - from;
  const around = whole.slice(from, offset + UUID_LENGTH);

  return [...around.matchAll(UUID)].some(
    ({ index }) => index <= start && start < index + UUID_LENGTH,
  );
};

const maskPhones = (text: string): string => {
  const maskPhone = (match: string, offset: number, whole: string): string => {
    const isDate =
      DATE_START.test(match) ||
      (/^\d{2}[-./]\d{2}(?!\d)/.test(match) &&
        YEAR_BEFORE.test(whole.slice(Math.max(0, offset - 5), offset)));

    return digitsOf(match).length < MIN_PHONE_DIGITS ||
      isDate ||
      isInUuid(offset, whole)
      ? match
      : BAR;
  };

  return text
    .replace(PHONE_INTERNATIONAL, maskPhone)
    .replace(PHONE_DUTCH, maskPhone);
};

/**
 * What a name says of its value: a secret, maybe one (`key`, `tokens`,
 * `token_name`: then the value decides), or nothing of the kind.
 */
const secrecyOf = (name: string): "secret" | "maybe" | "none" => {
  const words = (name.match(NAME_WORDS) ?? []).map((word) =>
    word.toLowerCase(),
  );
  const last = words[words.length - 1] ?? "";

  if (
    !words.some(
      (word) => SECRET_STEM.test(word) && !HARMLESS_WORD.test(word),
    )
  ) {
    return "none";
  }

  const isNamed = words.some((word, index) =>
    word === "key" || word === "keys"
      ? index > 0 && !PLAIN_KEYS.has(words[index - 1] ?? "")
      : SECRET_NAME_WORD.test(word) && !HARMLESS_WORD.test(word),
  );

  return isNamed && !ABOUT_SECRET.has(last) ? "secret" : "maybe";
};

/** Whether a field name says its value is a secret (`password`, `api_key`). */
export const isSecretName = (name: string): boolean =>
  secrecyOf(name) === "secret";

/** Whether a value is a secret, going by its field's name and its own look. */
export const isSecretValue = (name: string, value: string): boolean => {
  const secrecy = secrecyOf(name);

  return (
    value !== "" &&
    (secrecy === "secret" ||
      (secrecy === "maybe" && LOOKS_RANDOM.test(value)))
  );
};

/**
 * Rebuilds a `name = value` match with the value masked, in the quotes it
 * had. Left as it is when the name marks no secret or there is no value.
 */
const maskValueOf = (
  match: string,
  head: string,
  name: string,
  doubleQuoted: string | undefined,
  singleQuoted: string | undefined,
  bare: string | undefined,
): string => {
  const value = doubleQuoted ?? singleQuoted ?? bare ?? "";

  if (!isSecretValue(name, value)) {
    return match;
  }
  if (doubleQuoted !== undefined) {
    return `${head}"${BAR}"`;
  }
  if (singleQuoted !== undefined) {
    return `${head}'${BAR}'`;
  }

  return NO_VALUE.test(value) ? match : `${head}${BAR}`;
};

/** The same for a pattern whose name stands between quotes: `quote` is that mark. */
const maskQuotedName = (
  match: string,
  head: string,
  _quote: string,
  name: string,
  doubleQuoted: string | undefined,
  singleQuoted: string | undefined,
  bare: string | undefined,
): string =>
  maskValueOf(match, head, name, doubleQuoted, singleQuoted, bare);

/** Whether a value after its name in prose or in a table is a secret. */
const isLabelledSecret = (name: string, value: string): boolean =>
  /[\p{L}\p{N}]/u.test(value) &&
  !NO_VALUE.test(value) &&
  (PASSWORD_NAME.test(name)
    ? isSecretName(name)
    : isSecretValue(name, value) && LOOKS_SECRET.test(value));

/** Masks such a value, keeping the marks that close the sentence after it. */
const maskBare = (
  match: string,
  head: string,
  name: string,
  found: string,
): string => {
  const marks = CLOSING_MARKS.exec(found)?.[0] ?? "";
  const value = found.slice(0, found.length - marks.length);

  return isLabelledSecret(name, value) ? `${head}${BAR}${marks}` : match;
};

/**
 * The same for one that may stand in quotes: `quoted` runs to the closing
 * quote or, when there is none, to the end of the line.
 */
const maskLabelled = (
  match: string,
  head: string,
  name: string,
  quote: string | undefined,
  quoted: string | undefined,
  bare: string | undefined,
): string => {
  if (quote === undefined || quoted === undefined) {
    return maskBare(match, head, name, bare ?? "");
  }

  return isLabelledSecret(name, quoted) ? `${head}${quote}${BAR}` : match;
};

type MaskMatch = (match: string, ...groups: string[]) => string;

/** A stretch of the text and what is drawn in its place. */
type Region = { start: number; end: number; shown: string };

// How much of the text the values found for one pattern may cover, counted
// double where they overlap. Ordinary text stays far below it.
const COVER_PER_CHARACTER = 2;
const MIN_COVER = 100_000;

/**
 * The values to mask for a pattern whose first group is all before the value.
 *
 * The search goes on right after that head, never after the value: a value
 * may hold another name (`key: "password: x"`), and in a line with several
 * quotes there is no telling which one opens. So every name gets its turn,
 * and values may overlap. Null when that takes too long: the text is built
 * to be slow, and is then masked whole.
 */
const secretRegions = (
  text: string,
  pattern: RegExp,
  mask: MaskMatch,
): Region[] | null => {
  const regions: Region[] = [];
  let cover = Math.max(MIN_COVER, text.length * COVER_PER_CHARACTER);
  pattern.lastIndex = 0;

  for (
    let found = pattern.exec(text);
    found !== null;
    found = pattern.exec(text)
  ) {
    const [match, ...groups] = found;
    const headLength = Math.max(1, groups[0]?.length ?? 0);
    const start = found.index + headLength;
    const masked = mask(match, ...groups);

    if (masked !== match) {
      regions.push({
        start,
        end: found.index + match.length,
        shown: masked.slice(headLength),
      });
    }

    cover -= match.length - headLength;

    if (cover < 0) {
      return null;
    }

    pattern.lastIndex = start;
  }

  return regions;
};

/** Draws the regions; those that overlap become one, hiding all they cover. */
const drawRegions = (text: string, regions: Region[]): string => {
  const sorted = [...regions].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: Region[] = [];

  for (const region of sorted) {
    const last = merged[merged.length - 1];

    if (last === undefined || region.start >= last.end) {
      merged.push({ ...region });
    } else if (region.end > last.end) {
      last.end = region.end;
      last.shown = BAR;
    }
  }

  let result = "";
  let from = 0;

  for (const { start, end, shown } of merged) {
    result += text.slice(from, start) + shown;
    from = end;
  }

  return result + text.slice(from);
};

const maskPlainValue: MaskMatch = (match, head = "", name = "", value = "") =>
  isSecretValue(name, value) ? `${head}${BAR}` : match;

const NAMED_SECRETS: readonly (readonly [RegExp, MaskMatch])[] = [
  [CALL_SECRET, maskQuotedName as MaskMatch],
  [QUOTED_NAME_SECRET, maskQuotedName as MaskMatch],
  [ESCAPED_JSON_SECRET, maskPlainValue],
  [INLINE_SECRET, maskValueOf as MaskMatch],
  [YAML_SECRET, maskValueOf as MaskMatch],
  [LABELLED_SECRET, maskLabelled as MaskMatch],
  [TABLE_SECRET, maskBare],
  [XML_SECRET, maskPlainValue],
];

/** How far back a line is read to see whether a value stands inside quotes. */
const LOOK_BACK = 300;

/** The quote mark that is still open right before `at`, if any. */
const openQuote = (text: string, at: number): string | null => {
  // Only this stretch is searched for the line's start: on one very long line,
  // a search back through all of it for every name takes seconds.
  const near = text.slice(Math.max(0, at - LOOK_BACK), at);
  const from = at - near.length + near.lastIndexOf("\n") + 1;
  let open: string | null = null;

  for (let i = from; i < at; i += 1) {
    const mark = text[i] ?? "";

    if (mark === "\\") {
      i += 1;
    } else if (mark === open) {
      open = null;
    } else if (
      open === null &&
      (mark === '"' ||
        // Between two letters it is an apostrophe: `don't`.
        (mark === "'" && !/\p{L}'\p{L}/u.test(text.slice(i - 1, i + 2))))
    ) {
      open = mark;
    }
  }

  return open;
};

/** Where the quote that opens at `at` closes on its line, or -1. */
const closingQuote = (text: string, at: number): number => {
  const mark = text[at];

  for (let i = at + 1; i < text.length && text[i] !== "\n"; i += 1) {
    if (text[i] === "\\" && mark === '"') {
      i += 1;
    } else if (text[i] === mark) {
      return i;
    }
  }

  return -1;
};

/**
 * Where to read on after a backslash. An escaped quote may open a value in a
 * command that itself stands in quotes: then after the one that closes it.
 */
const escapedEnd = (text: string, at: number, isFirst: boolean): number => {
  let last = at;

  // Several in a row are one escape inside a quoted command.
  while (text[last + 1] === "\\") {
    last += 1;
  }

  const next = text[last + 1] ?? "";

  // After an even number of them, a quote is a real one: read on from there.
  const isRealQuote =
    (next === '"' || next === "'") && (last - at + 1) % 2 === 0;

  if (next === "\n" || isRealQuote) {
    return last + 1;
  }

  const mayOpen =
    (next === '"' || next === "'") &&
    (isFirst || /[\p{L}\p{N}]/u.test(text[last + 2] ?? ""));

  if (mayOpen) {
    for (let i = last + 2; i < text.length && text[i] !== "\n"; i += 1) {
      if (text[i] === "\\" && text[i + 1] === next) {
        return i + 2;
      }
    }

    if (isFirst) {
      const lineEnd = text.indexOf("\n", last);

      return lineEnd === -1 ? text.length : lineEnd;
    }
  }

  return Math.min(last + 2, text.length);
};

/**
 * Where the value that starts at `start` ends, read as a shell reads a word:
 * quoted parts and escaped spaces belong to it. A quote that never closes
 * takes the rest of the line. `findOuter` gives the quote the whole stands in,
 * which ends it: `-d "password=x"`. Asked only at a quote, as it takes time.
 */
const wordEnd = (
  text: string,
  start: number,
  findOuter: () => string | null,
): number => {
  let outer: string | null | undefined;
  let i = start;

  while (i < text.length) {
    const mark = text[i] ?? "";
    const isLastMark = !/[\p{L}\p{N}]/u.test(text[i + 1] ?? "");

    if (/\s/.test(mark)) {
      return i;
    }

    if (mark === "\\") {
      i = escapedEnd(text, i, i === start);
    } else if (mark === '"' || mark === "'") {
      const close = closingQuote(text, i);

      // `outer` is a guess: an apostrophe earlier on the line fools it. So a
      // value that starts with a quote, or with backslashes and then a quote,
      // is read as quoted when it can be.
      outer = outer === undefined ? findOuter() : outer;
      const isAtStart = /^\\*$/.test(text.slice(start, i));

      if (mark === outer && isLastMark && (!isAtStart || close === -1)) {
        return i;
      }

      if (close === -1) {
        const lineEnd = text.indexOf("\n", i);

        return lineEnd === -1 ? text.length : lineEnd;
      }

      i = close + 1;
    } else if (
      (mark === "`" && isLastMark) ||
      (mark === "&" && /^&[\w.%[\]-]{1,64}=/.test(text.slice(i, i + 66)))
    ) {
      return i;
    } else {
      i += 1;
    }
  }

  return text.length;
};

/** The values after `NAME=` or `--name`; null when that takes too long. */
const wordRegions = (text: string, head: RegExp): Region[] | null => {
  const regions: Region[] = [];
  let cover = Math.max(MIN_COVER, text.length * COVER_PER_CHARACTER);

  for (const found of text.matchAll(head)) {
    const name = found[1] ?? "";
    const start = found.index + found[0].length;
    const end = wordEnd(text, start, () => openQuote(text, found.index));
    const word = text.slice(start, end);
    const mark = word[0] ?? "";
    const isQuoted =
      (mark === '"' || mark === "'") &&
      closingQuote(text, start) === end - 1;
    const value = isQuoted ? word.slice(1, -1) : word;

    // What follows the value without a space (`&amp;…`, `&& run`) must not make
    // it look less like a key.
    const isSecret =
      isSecretValue(name, value) ||
      isSecretValue(name, value.split(/["'`&\\]/, 1)[0] ?? "");

    if (isSecret && (isQuoted || !NO_VALUE.test(value))) {
      regions.push({
        start,
        end,
        shown: isQuoted ? `${mark}${BAR}${mark}` : BAR,
      });
    }

    cover -= word.length;

    if (cover < 0) {
      return null;
    }
  }

  return regions;
};

/**
 * The passwords in `scheme://user:password@host`, up to the last `@` of the
 * URL: one inside the password may stand there unescaped, as may a slash.
 * That can hide a part of the host or path too, never show a part of the
 * password. Read by hand, as one pattern for this gets slow on long text.
 */
const urlRegions = (text: string): Region[] => {
  const regions: Region[] = [];
  let end = -1;
  let lastAt = -1;
  URL_USER.lastIndex = 0;

  for (
    let found = URL_USER.exec(text);
    found !== null;
    found = URL_USER.exec(text)
  ) {
    const start = found.index + found[0].length;

    // Looked up once per stretch without white space or quotes.
    if (start > end) {
      URL_END.lastIndex = start;
      end = URL_END.exec(text)?.index ?? text.length;
      lastAt = text.lastIndexOf("@", end - 1);
    }

    const isPort =
      /^(?:https?|wss?)$/i.test(found[1] ?? "") &&
      WEB_PORT.test(text.slice(start, Math.min(end, start + 6)));

    if (lastAt > start && !isPort) {
      regions.push({ start, end: lastAt, shown: BAR });
      URL_USER.lastIndex = lastAt;
    }
  }

  return regions;
};

// Secrets known by their own form, with no name needed.
const FORMS: readonly RegExp[] = [
  KEY_BLOCK,
  SECRET_PREFIX,
  NPM_TOKEN,
  SENDGRID_KEY,
  AWS_KEY,
  GOOGLE_KEY,
  JWT,
];
// The same, where the first group stands before the secret and stays.
const FORMS_WITH_HEAD: readonly RegExp[] = [
  KEY_LINE,
  SLACK_WEBHOOK,
  BEARER,
  AUTH_HEADER,
];

const formRegions = (text: string, pattern: RegExp, hasHead: boolean): Region[] =>
  [...text.matchAll(pattern)].map((found) => ({
    start: found.index + (hasHead ? (found[1]?.length ?? 0) : 0),
    end: found.index + found[0].length,
    shown: BAR,
  }));

/**
 * The passwords in the flags of a command, wherever they stand in it. With
 * `hasUser` the word is `user:password`, and what is before the colon stays.
 */
const commandRegions = (
  text: string,
  command: RegExp,
  flag: RegExp,
  hasUser: boolean,
): Region[] => {
  const regions: Region[] = [];
  command.lastIndex = 0;

  for (
    let found = command.exec(text);
    found !== null;
    found = command.exec(text)
  ) {
    const from = found.index + found[0].length;
    COMMAND_REST.lastIndex = from;
    const rest = COMMAND_REST.exec(text)?.[0] ?? "";

    for (const { start, end } of formRegions(rest, flag, true)) {
      const word = rest.slice(start, end);
      const colon = hasUser ? word.indexOf(":") : -1;

      if (hasUser && colon === -1) {
        continue;
      }

      // The closing quote stays when the whole word stands in quotes.
      const isQuoted = colon > 0 && /^(["'])[^"'\\]*\1$/.test(word);
      regions.push({
        start: from + start + colon + 1,
        end: from + end - (isQuoted ? 1 : 0),
        shown: BAR,
      });
    }

    command.lastIndex = from + rest.length;
  }

  return regions;
};

/**
 * Masks all secrets. Every rule reads the text as it is, never the result of
 * another: a bar over `Bearer` must not hide what makes the next word a token.
 */
const maskSecrets = (text: string): string => {
  const regions = [
    ...FORMS.flatMap((pattern) => formRegions(text, pattern, false)),
    ...FORMS_WITH_HEAD.flatMap((pattern) => formRegions(text, pattern, true)),
    ...urlRegions(text),
    ...commandRegions(text, MYSQL, MYSQL_FLAG, false),
    ...commandRegions(text, CURL, CURL_FLAG, true),
  ];

  const named = [
    ...NAMED_SECRETS.map(([pattern, mask]) =>
      secretRegions(text, pattern, mask),
    ),
    wordRegions(text, ASSIGNED_NAME),
    wordRegions(text, FLAG_NAME),
  ];

  for (const found of named) {
    if (found === null) {
      return BAR;
    }

    // One by one: a spread of a very long list overflows the stack.
    for (const region of found) {
      regions.push(region);
    }
  }

  return drawRegions(text, regions);
};

const escapeRegExp = (text: string): string =>
  text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The listed names, cleaned: trimmed, empty and one-character names dropped,
 * duplicates removed, longest first so `Jan de Vries` wins over `Jan`.
 */
export const cleanNames = (names: readonly unknown[]): string[] => {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const name of names) {
    if (typeof name !== "string") {
      continue;
    }

    const trimmed = name.trim().replace(/\s+/g, " ");
    const folded = trimmed.toLowerCase();

    if (trimmed.length >= MIN_NAME_LENGTH && !seen.has(folded)) {
      seen.add(folded);
      result.push(trimmed);
    }
  }

  return result.sort((a, b) => b.length - a.length);
};

/** One regex for all listed names, whole word, any case; null when none. */
const namesPattern = (names: readonly string[]): RegExp | null => {
  if (names.length === 0) {
    return null;
  }

  const alternatives = names.map((name) =>
    name.split(" ").map(escapeRegExp).join("\\s+"),
  );

  return new RegExp(
    `(?<![\\p{L}\\p{N}_])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}_])`,
    "giu",
  );
};

/**
 * Builds the masker for a names list: every regex is compiled here, once, so
 * drawing a row only runs them.
 */
export const createMasker = (names: readonly unknown[]): Masker => {
  const namesRegExp = namesPattern(cleanNames(names));

  return (text: string): string => {
    if (text === "") {
      return text;
    }

    let masked = maskSecrets(text);
    masked = masked.replace(EMAIL, BAR);
    masked = maskIbans(masked);
    masked = masked.replace(POSTCODE_NUMBER, BAR);
    masked = masked.replace(STREET_POSTCODE, BAR);
    // Phones before BSNs: the last nine digits of a phone number can pass the
    // 11-check by chance, which would leave its country code showing.
    masked = maskPhones(masked);
    masked = masked.replace(BSN_CANDIDATE, (match) =>
      isValidBsn(match) ? BAR : match,
    );
    masked = masked.replace(MONEY_BEFORE, BAR).replace(MONEY_AFTER, BAR);

    if (namesRegExp !== null) {
      masked = masked.replace(namesRegExp, BAR);
    }

    return masked;
  };
};

/** Masks one text with a names list; builds the regexes on each call. */
export const mask = (text: string, names: readonly string[]): string =>
  createMasker(names)(text);
