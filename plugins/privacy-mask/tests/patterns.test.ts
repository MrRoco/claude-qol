// Unit tests of the masking rules. Every sample is made up: example.* domains,
// documentation IBANs and BSN test numbers that pass the 11-check.
import { describe, expect, test } from "claude-code/testing";

import {
  BAR,
  cleanNames,
  createMasker,
  isSecretName,
  isValidBsn,
  isValidIban,
  mask,
} from "../hooks/patterns";

const NO_NAMES: readonly string[] = [];
const plain = (text: string): string => mask(text, NO_NAMES);

describe("email", () => {
  test("an address is masked, the words around it stay", () => {
    expect(plain("Mail jan@example.nl today")).toBe(`Mail ${BAR} today`);
    expect(plain("<piet.de-boer+test@mail.example.com>")).toBe(`<${BAR}>`);
  });

  test("a package version or a bare @ is not an address", () => {
    expect(plain("eslint@8.57.0 and @types/node")).toBe(
      "eslint@8.57.0 and @types/node",
    );
  });
});

describe("phone", () => {
  test("Dutch forms are masked", () => {
    expect(plain("Bel 06-12345678.")).toBe(`Bel ${BAR}.`);
    expect(plain("Bel 0612345678")).toBe(`Bel ${BAR}`);
    expect(plain("Kantoor 020 123 4567")).toBe(`Kantoor ${BAR}`);
  });

  test("international forms are masked", () => {
    expect(plain("Call +31 6 12345678 now")).toBe(`Call ${BAR} now`);
    expect(plain("Call +31 (0)20 123 4567")).toBe(`Call ${BAR}`);
    expect(plain("Call +1 (555) 123-4567")).toBe(`Call ${BAR}`);
  });

  test("short numbers and versions are left", () => {
    expect(plain("Room 0612 and +31 6 1234")).toBe("Room 0612 and +31 6 1234");
    expect(plain("port 8080, 3 files")).toBe("port 8080, 3 files");
  });
});

describe("money", () => {
  test("Dutch and English formats are masked", () => {
    expect(plain("Total € 1.234,56 incl.")).toBe(`Total ${BAR} incl.`);
    expect(plain("Total €12,50.")).toBe(`Total ${BAR}.`);
    expect(plain("Price $99.95")).toBe(`Price ${BAR}`);
    expect(plain("Paid 1,234 EUR")).toBe(`Paid ${BAR}`);
    expect(plain("Paid EUR 250")).toBe(`Paid ${BAR}`);
    expect(plain("Costs USD 1,000.00 and £40")).toBe(`Costs ${BAR} and ${BAR}`);
    expect(plain("Prijs € 15,-")).toBe(`Prijs ${BAR}`);
  });

  test("numbers without a currency are left", () => {
    expect(plain("Version 1.234,56 and 1,234 items")).toBe(
      "Version 1.234,56 and 1,234 items",
    );
    expect(plain("EURO 2024 and NEUR 12")).toBe("EURO 2024 and NEUR 12");
  });
});

describe("IBAN", () => {
  test("the mod-97 check", () => {
    expect(isValidIban("NL91ABNA0417164300")).toBe(true);
    expect(isValidIban("NL91 ABNA 0417 1643 00")).toBe(true);
    expect(isValidIban("GB82WEST12345698765432")).toBe(true);
    expect(isValidIban("NL91ABNA0417164301")).toBe(false);
    expect(isValidIban("NL91ABNA")).toBe(false);
  });

  test("a valid IBAN is masked, with or without spaces", () => {
    expect(plain("IBAN NL91 ABNA 0417 1643 00 graag")).toBe(
      `IBAN ${BAR} graag`,
    );
    expect(plain("to DE89370400440532013000.")).toBe(`to ${BAR}.`);
  });

  test("a capital word after an IBAN does not hide it", () => {
    expect(plain("NL91ABNA0417164300 EUR")).toBe(`${BAR} EUR`);
  });

  test("an IBAN that fails the check is left", () => {
    expect(plain("NL91ABNA0417164301")).toBe("NL91ABNA0417164301");
  });
});

describe("BSN", () => {
  test("the 11-check", () => {
    expect(isValidBsn("111222333")).toBe(true);
    expect(isValidBsn("123456782")).toBe(true);
    expect(isValidBsn("123.45.678.2")).toBe(true);
    expect(isValidBsn("123456789")).toBe(false);
    expect(isValidBsn("000000000")).toBe(false);
    expect(isValidBsn("12345678")).toBe(false);
  });

  test("nine digits passing the check are masked, with spaces or dots", () => {
    expect(plain("BSN 111222333.")).toBe(`BSN ${BAR}.`);
    expect(plain("BSN 1234 56 782")).toBe(`BSN ${BAR}`);
    expect(plain("BSN 123.456.782")).toBe(`BSN ${BAR}`);
  });

  test("nine digits failing the check, or part of a longer number, are left", () => {
    expect(plain("Order 123456789")).toBe("Order 123456789");
    expect(plain("Id 1234567820")).toBe("Id 1234567820");
  });
});

describe("postcode with house number", () => {
  test("postcode plus number is masked", () => {
    expect(plain("Adres: 1234 AB 12, Utrecht")).toBe(`Adres: ${BAR}, Utrecht`);
    expect(plain("Adres: 1234AB 12a")).toBe(`Adres: ${BAR}`);
  });

  test("a postcode alone is left", () => {
    expect(plain("1234 AB Utrecht")).toBe("1234 AB Utrecht");
    expect(plain("in 2024 is 12")).toBe("in 2024 is 12");
  });
});

describe("secrets", () => {
  test("known key prefixes are masked", () => {
    const samples = [
      "sk-proj-AbCdEf1234567890",
      "sk_live_AbCdEf1234567890",
      "ghp_AbCdEf1234567890AbCd",
      "gho_AbCdEf1234567890AbCd",
      "xoxb-1234567890-AbCdEf",
      "xoxp-1234567890-AbCdEf",
      "glpat-AbCdEf1234567890",
      "AKIAABCDEFGHIJKLMNOP",
      "AIzaSyAbCdEf1234567890AbCdEf",
    ];

    for (const sample of samples) {
      expect(plain(`key ${sample} end`)).toBe(`key ${BAR} end`);
    }
  });

  test("a Bearer token and a JWT are masked", () => {
    expect(plain("Authorization: Bearer abc.DEF-123_xyz")).toBe(
      `Authorization: Bearer ${BAR}`,
    );
    expect(plain("token eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl")).toBe(
      `token ${BAR}`,
    );
  });

  test("the value of a KEY=value line is masked, the name stays", () => {
    expect(plain("API_KEY=abc123")).toBe(`API_KEY=${BAR}`);
    expect(plain("export DB_PASSWORD='two words'")).toBe(
      `export DB_PASSWORD='${BAR}'`,
    );
    expect(plain('github_token = "x y"')).toBe(`github_token = "${BAR}"`);
    expect(plain("MYSQL_PWD=hunter2 next")).toBe(`MYSQL_PWD=${BAR} next`);
    expect(plain("url?token=abc&page=2")).toBe(`url?token=${BAR}&page=2`);
    expect(plain("client_secret=s3cr3t")).toBe(`client_secret=${BAR}`);
  });

  test("the value of a JSON secret is masked", () => {
    expect(plain('{"apiKey": "abc123", "name": "demo"}')).toBe(
      `{"apiKey": "${BAR}", "name": "demo"}`,
    );
    expect(plain('{"Password":"hunter2"}')).toBe(`{"Password":"${BAR}"}`);
  });

  test("lookalikes are left", () => {
    expect(plain("task-runner and risk-free")).toBe(
      "task-runner and risk-free",
    );
    expect(plain("if (pass == null)")).toBe("if (pass == null)");
    expect(plain("open example.config.json")).toBe("open example.config.json");
    expect(plain("NAME=demo")).toBe("NAME=demo");
  });
});

describe("names", () => {
  test("listed names are masked whole word, any case, longest first", () => {
    const maskText = createMasker(["Jan", "Jan de Vries", "Acme Holding"]);

    expect(maskText("Met jan de  vries en JAN van ACME holding.")).toBe(
      `Met ${BAR} en ${BAR} van ${BAR}.`,
    );
  });

  test("a name inside a longer word is left", () => {
    const maskText = createMasker(["Jan"]);

    expect(maskText("Januari and Jansen")).toBe("Januari and Jansen");
  });

  test("names with accents and regex characters work", () => {
    const maskText = createMasker(["José", "C++ Team"]);

    expect(maskText("Hoi José, de c++ team is klaar")).toBe(
      `Hoi ${BAR}, de ${BAR} is klaar`,
    );
  });

  test("the list is cleaned: trimmed, short and duplicate names dropped", () => {
    expect(cleanNames(["  Jan  ", "J", "", "jan", 42, "Jan de Vries"])).toEqual(
      ["Jan de Vries", "Jan"],
    );
    expect(createMasker(["J", " "])("J is here")).toBe("J is here");
  });
});

describe("mixed text", () => {
  test("a sample with every kind keeps its plain words", () => {
    const maskText = createMasker(["Piet Jansen"]);
    const text = [
      "Klant Piet Jansen (piet@example.nl, 06-12345678)",
      "Adres 1234 AB 12, BSN 111222333",
      "IBAN NL91ABNA0417164300, open: € 1.234,56",
      "STRIPE_KEY=sk_live_AbCdEf1234567890",
    ].join("\n");

    expect(maskText(text)).toBe(
      [
        `Klant ${BAR} (${BAR}, ${BAR})`,
        `Adres ${BAR}, BSN ${BAR}`,
        `IBAN ${BAR}, open: ${BAR}`,
        `STRIPE_KEY=${BAR}`,
      ].join("\n"),
    );
  });

  test("an empty text stays empty", () => {
    expect(plain("")).toBe("");
  });
});

describe("review additions", () => {
  test("Dutch area code in brackets and the 00 dialling form are masked", () => {
    expect(plain("Bel (020) 123 4567.")).toBe(`Bel ${BAR}.`);
    expect(plain("Bel 0031 6 12345678")).toBe(`Bel ${BAR}`);
    expect(plain("Zie (020) 123 en 0031 6")).toBe("Zie (020) 123 en 0031 6");
  });

  test("an IBAN in lower case is masked when it passes the check", () => {
    expect(plain("iban nl91 abna 0417 1643 00 ok")).toBe(`iban ${BAR} ok`);
    expect(plain("iban nl91abna0417164301")).toBe("iban nl91abna0417164301");
  });

  test("a postcode in lower case is masked when written against the digits", () => {
    expect(plain("Adres 1234ab 12")).toBe(`Adres ${BAR}`);
    // With a space between, capitals only, to keep prose like `in 2024 is 12` out.
    expect(plain("Adres 1234 ab 12")).toBe("Adres 1234 ab 12");
  });

  test("a YAML-style secret at the start of a line is masked", () => {
    expect(plain("api_key: abc123")).toBe(`api_key: ${BAR}`);
    expect(plain("db:\n  password: 'two words' # local")).toBe(
      `db:\n  password: '${BAR}' # local`,
    );
    expect(plain("- github_token: tok123")).toBe(`- github_token: ${BAR}`);
    expect(plain("The key: we ship today")).toBe("The key: we ship today");
    expect(plain("api_key:")).toBe("api_key:");
  });

  test("bearer in any case, with a real token, is masked", () => {
    expect(plain("authorization: bearer abcdEFGH1234")).toBe(
      `authorization: bearer ${BAR}`,
    );
    expect(plain("AUTHORIZATION: BEARER abcdEFGH1234")).toBe(
      `AUTHORIZATION: BEARER ${BAR}`,
    );
    expect(plain("the bearer of bad news")).toBe("the bearer of bad news");
  });

  test("sk_test_ keys are masked", () => {
    expect(plain("key sk_test_AbCdEf1234567890 end")).toBe(`key ${BAR} end`);
    expect(plain("desk_test_runner")).toBe("desk_test_runner");
  });

  test("a JSON secret value with escaped quotes is masked whole", () => {
    expect(plain('{"password": "a\\"b c", "user": "demo"}')).toBe(
      `{"password": "${BAR}", "user": "demo"}`,
    );
  });

  test("a long run of secret words is masked quickly", () => {
    const maskText = createMasker(["Piet Jansen"]);
    const runs = [
      "key".repeat(70_000),
      `"${"key".repeat(70_000)}`,
      `${"key".repeat(70_000)} = x`,
    ];

    for (const text of runs) {
      const started = Date.now();
      maskText(text);
      expect(Date.now() - started).toBeLessThan(100);
    }
  });

  test("field names that mark a secret", () => {
    expect(isSecretName("password")).toBe(true);
    expect(isSecretName("API_KEY")).toBe(true);
    expect(isSecretName("accessToken")).toBe(true);
    expect(isSecretName("command")).toBe(false);
    expect(isSecretName("file_path")).toBe(false);
  });
});

describe("more secret formats", () => {
  // Built from parts, so no scanner takes a made-up sample for a real key.
  const body = "AbCdEf1234567890AbCdEf1234567890AbCd";

  test("tokens of common services are masked", () => {
    const samples = [
      `github_pat_${body}`,
      `ghs_${body}`,
      `ghu_${body}`,
      `xoxs-${body}`,
      `xapp-1-${body}`,
      `rk_live_${body}`,
      `whsec_${body}`,
      `npm_${body}`,
      `pat-eu1-${body}`,
      `ATATT3x${body}`,
      `SG.${body}.${body}`,
      "ASIAABCDEFGHIJKLMNOP",
    ];

    for (const sample of samples) {
      expect(plain(`see ${sample} end`)).toBe(`see ${BAR} end`);
    }

    expect(plain(`https://hooks.slack.com/services/T0/B0/${body}`)).toBe(
      `https://hooks.slack.com/services/${BAR}`,
    );
    expect(plain("npm_config_registry and npm_lifecycle_event")).toBe(
      "npm_config_registry and npm_lifecycle_event",
    );
  });

  test("a private key block is masked, whole, cut off or line by line", () => {
    const line = "MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7abcdEFGH1234";
    const begin = "-----BEGIN RSA PRIVATE KEY-----";
    const end = "-----END RSA PRIVATE KEY-----";

    expect(plain(`a\n${begin}\n${line}\nQ29k\n${end}\nb`)).toBe(`a\n${BAR}\nb`);
    expect(plain(`${begin}\n${line}\n${line}`)).toBe(BAR);
    expect(plain(`"${begin}\\n${line}\\n${end}\\n"`)).toBe(`"${BAR}\\n"`);
    // A diff or a numbered listing hands its lines over one at a time.
    expect(plain(`+${line}`)).toBe(`+${BAR}`);
    expect(plain(`   12→${line}`)).toBe(`   12→${BAR}`);
    // A checksum is no key.
    const sum = "a1b2c3d4".repeat(8);
    expect(plain(sum)).toBe(sum);
    expect(plain("a `-----BEGIN PRIVATE KEY-----` line")).toBe(
      "a `-----BEGIN PRIVATE KEY-----` line",
    );
  });

  test("credentials in headers, URLs and command flags are masked", () => {
    expect(plain("Authorization: Basic dXNlcjpwYXNz")).toBe(
      `Authorization: Basic ${BAR}`,
    );
    expect(plain("mysql://app:hunter2@localhost/db")).toBe(
      `mysql://app:${BAR}@localhost/db`,
    );
    expect(plain("redis://:hunter2@localhost:6379")).toBe(
      `redis://:${BAR}@localhost:6379`,
    );
    expect(plain("mysql -u app -phunter2 shop")).toBe(
      `mysql -u app -p${BAR} shop`,
    );
    expect(plain("curl -u app:hunter2 https://example.com")).toBe(
      `curl -u app:${BAR} https://example.com`,
    );
    expect(plain("tool --password hunter2 --api-key 'a b' run")).toBe(
      `tool --password ${BAR} --api-key '${BAR}' run`,
    );
    expect(plain("open http://localhost:8080/@scope/pkg")).toBe(
      "open http://localhost:8080/@scope/pkg",
    );
    expect(plain("mkdir -p src/hooks")).toBe("mkdir -p src/hooks");
  });

  test("PHP, JavaScript, XML and escaped JSON secrets are masked", () => {
    const cases = [
      ["'password' => 'hunter2',", `'password' => '${BAR}',`],
      ["define('DB_PASSWORD', 'hunter2');", `define('DB_PASSWORD', '${BAR}');`],
      ["$config['password'] = 'hunter2';", `$config['password'] = '${BAR}';`],
      ["'password' => env('DB_PASSWORD', 'hunter2')", `'password' => env('DB_PASSWORD', '${BAR}')`],
      ["{ user: 'app', password: 'hunter2' }", `{ user: 'app', password: '${BAR}' }`],
      ["{'password': 'hunter2'}", `{'password': '${BAR}'}`],
      ["<password>hunter2</password>", `<password>${BAR}</password>`],
      ['-d "{\\"password\\":\\"hunter2\\"}"', `-d "{\\"password\\":\\"${BAR}\\"}"`],
      ["wachtwoord: hunter2", `wachtwoord: ${BAR}`],
      ["Wachtwoord = hunter2", `Wachtwoord = ${BAR}`],
    ] as const;

    for (const [text, expected] of cases) {
      expect(plain(text)).toBe(expected);
    }
  });

  test("a YAML secret behind a diff mark, line number or file name is masked", () => {
    for (const head of ["+  ", "-  ", "12:  ", "    12→  ", "config/app.yml:", "app.yml:12:  "]) {
      expect(plain(`${head}password: hunter2`)).toBe(`${head}password: ${BAR}`);
    }
  });

  test("a password inside a line, a Markdown label or a table is masked", () => {
    const cases = [
      ["Zoe, 1234, password: hunter2, ok", `Zoe, 1234, password: ${BAR}, ok`],
      ["(wachtwoord: hunter2).", `(wachtwoord: ${BAR}).`],
      ["- **Password:** hunter2", `- **Password:** ${BAR}`],
      ["**Password**: `hunter2`", `**Password**: \`${BAR}\``],
      ["the token: abcd1234efgh is new", `the token: ${BAR} is new`],
      ["| Password | hunter2 |", `| Password | ${BAR} |`],
      ["| API_KEY | `abcd1234` | x |", `| API_KEY | ${BAR} | x |`],
    ] as const;

    for (const [text, expected] of cases) {
      expect(plain(text)).toBe(expected);
    }

    for (const text of [
      "The token: a short story",
      "login(user: string, password: string): void",
      "| Password | --- |",
      "| Tokens | 4,000 |",
      "| Token | Meaning |",
    ]) {
      expect(plain(text)).toBe(text);
    }
  });

  test("names that only look like a secret keep their value", () => {
    for (const text of [
      "Passed: 12 tests",
      "Tokens: 4,000",
      "max_tokens: 2048",
      "token_type: bearer",
      "keywords: seo",
      "<li key={item.id}>",
      "const tokens = split(text)",
      '"key": "SUP-123"',
      "primary_key: id",
      "monkey = banana",
      "password: string;",
      "token => token.id",
    ]) {
      expect(plain(text)).toBe(text);
    }

    for (const name of ["dbPassword", "DBPassword", "userpass", "authtoken", "AWS_ACCESS_KEY_ID", "stripeKey", "wachtwoord"]) {
      expect(isSecretName(name)).toBe(true);
    }

    for (const name of ["key", "keys", "tokens", "tokenCount", "compass", "cacheKey", "passed"]) {
      expect(isSecretName(name)).toBe(false);
    }
  });
});

describe("Dutch notation", () => {
  test("street and number before the postcode are masked", () => {
    expect(plain("Adres: Dorpsstraat 12, 1234 AB Utrecht")).toBe(
      `Adres: ${BAR} Utrecht`,
    );
    expect(plain("Laan van Meerdervoort 12-a\n1234AB Den Haag")).toBe(
      `${BAR} Den Haag`,
    );
    expect(plain("Release 12, 2024 is out")).toBe("Release 12, 2024 is out");
  });

  test("amounts in words and thousands are masked", () => {
    expect(plain("Kost 1.234,56 euro per jaar")).toBe(`Kost ${BAR} per jaar`);
    expect(plain("Budget 15k euro")).toBe(`Budget ${BAR}`);
    expect(plain("Budget € 15k of € 1,5 miljoen")).toBe(
      `Budget ${BAR} of ${BAR}`,
    );
    expect(plain("15k regels in euro")).toBe("15k regels in euro");
  });

  test("phone numbers with other separators are masked; dates are not", () => {
    for (const phone of ["06 - 12345678", "06/12345678", "06\u00a012345678", "+31\u00a06\u00a012345678", "020/123 45 67"]) {
      expect(plain(`Bel ${phone} nu`)).toBe(`Bel ${BAR} nu`);
    }

    for (const date of ["01-02-2026 10:30", "01/02/2026 10:30", "2026-12-23 13:28:52", "09.12.2026 08"]) {
      expect(plain(date)).toBe(date);
    }
  });

  test("an IBAN or BSN with other separators is masked", () => {
    for (const separator of ["\u00a0", ".", "-"]) {
      const iban = ["NL91", "ABNA", "0417", "1643", "00"].join(separator);
      expect(plain(`IBAN ${iban} graag`)).toBe(`IBAN ${BAR} graag`);
    }

    expect(plain("BSN 1234-56-782")).toBe(`BSN ${BAR}`);

    for (const id of [
      "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
      "6ba7b810-0000-1000-8000-00805f9b34fb",
      "0123456789abcdef0123456789abcdef01234567",
    ]) {
      expect(plain(id)).toBe(id);
    }
  });
});

/** Each takes well under a second; searched without a limit, about 10 s. */
const SLOW_MS = 1_500;

/**
 * How long a call takes: the quickest of up to three tries, so that a busy
 * moment of the computer is not taken for a slow search.
 */
const quickest = (call: () => void): number => {
  let best = Infinity;

  for (let i = 0; i < 3 && best >= SLOW_MS; i += 1) {
    const started = Date.now();
    call();
    best = Math.min(best, Date.now() - started);
  }

  return best;
};

// One test for each, as a test has a time limit of its own.
describe("long odd inputs are masked quickly", () => {
  const maskText = createMasker(["Piet Jansen"]);

  for (const [i, text] of [
    " ".repeat(200_000),
    "-".repeat(200_000),
    "+ ".repeat(100_000),
    "Aa ".repeat(70_000),
    "a.b:".repeat(50_000),
    "mysql ".repeat(35_000),
    "'token".repeat(35_000),
    "0 ".repeat(100_000),
    "A1b2".repeat(50_000),
    "-----BEGIN PRIVATE KEY-----\n".repeat(5_000),
    "password: ".repeat(20_000),
    "| password ".repeat(20_000),
    'password: "a" '.repeat(14_000),
    'token: "'.repeat(25_000),
    "mysql://a:".repeat(20_000),
    "mysql://a:b@".repeat(18_000),
    "mysql://".repeat(25_000),
    "token=".repeat(33_000),
    'token="a'.repeat(25_000),
    `${"'".repeat(1_000)}token=a'`.repeat(200),
    'token=\\"a'.repeat(20_000),
    `curl ${'-u \\"'.repeat(40_000)}`,
    `token=${"\\".repeat(200_000)}`,
    `mysql -p${"\\".repeat(200_000)}`,
    "x:".repeat(100_000),
    "curl ".repeat(40_000),
    "curl -u a:".repeat(20_000),
    `curl -${"u".repeat(200_000)}`,
    `curl ${"-u".repeat(100_000)}`,
    `curl ${'-u "'.repeat(50_000)}`,
    `mysql ${' -p\\"'.repeat(40_000)}`,
    `curl ${"'".repeat(200_001)}`,
    `mysql ${'\\"'.repeat(100_000)}`,
    "mysql -p\n".repeat(22_000),
    'key="'.repeat(40_000),
    "<key>".repeat(40_000),
    "token: key: ".repeat(18_000),
    "00-".repeat(60_000),
    // One long line with many names, as in minified code.
    "--key key=".repeat(20_000),
  ].entries()) {
    test(`${i + 1}: ${JSON.stringify(text.slice(0, 20))}`, () => {
      expect(quickest(() => maskText(text))).toBeLessThan(SLOW_MS);
    });
  }
});

describe("security review", () => {
  test("a name that may mark a secret is masked when its value looks like one", () => {
    for (const name of ["KEY", "TOKENS", "mykey", "encryptionkey", "token_name", "public_key", "tokenvalue"]) {
      expect(plain(`${name}=abcd1234efgh`)).toBe(`${name}=${BAR}`);
    }

    expect(plain('"key": "abcd1234efgh5678"')).toBe(`"key": "${BAR}"`);

    // These say so clearly: any value goes.
    for (const name of ["passcode", "PASSCODE", "sshpass", "rootpass", "authkey", "secretvalue", "PASSWORD2"]) {
      expect(plain(`${name}=hunter`)).toBe(`${name}=${BAR}`);
      expect(isSecretName(name)).toBe(true);
    }

    for (const text of [
      "PASSWORD_LENGTH=12",
      "monkey = abcd1234efgh",
      "keywords: seo2026tips",
      "compass=north",
      "bypass=yes",
      '"key": "SUPPORT-12345"',
      "max_tokens=20480000",
      "<li key={item2.identifier}>",
    ]) {
      expect(plain(text)).toBe(text);
    }
  });

  test("a phone number or BSN after a slash or dash is masked", () => {
    for (const [text, expected] of [
      ["tel/0612345678", `tel/${BAR}`],
      ["06-12345678/06-87654321", `${BAR}/${BAR}`],
      ["0612345678/0687654321", `${BAR}/${BAR}`],
      ["+31612345678/0687654321", `${BAR}/${BAR}`],
      ["Tel.-0612345678", `Tel.-${BAR}`],
      ["x-0031612345678", `x-${BAR}`],
      ["BSN-123456782", `BSN-${BAR}`],
      ["0612345678nl", `${BAR}nl`],
    ] as const) {
      expect(plain(text)).toBe(expected);
    }

    // A UUID nearby does not hide the number from the rule.
    const uuid = "6ba7b810-0000-1000-8000-00805f9b34fb";
    expect(plain(`${uuid} 0612345678 ${uuid}`)).toBe(`${uuid} ${BAR} ${uuid}`);

    for (const text of ["2026-01-02 1030", "2026/01/02 10.30.45", "log-01-02-2026 10"]) {
      expect(plain(text)).toBe(text);
    }
  });

  test("a quoted value after a label is masked up to its closing quote", () => {
    for (const [text, expected] of [
      ['x, password: "two words here" ok', `x, password: "${BAR}" ok`],
      ["- **Password:** `two words` ok", `- **Password:** \`${BAR}\` ok`],
      ['(password: "a b").', `(password: "${BAR}").`],
      ["x, password: 'two words' ok", `x, password: '${BAR}' ok`],
      // Never closed: the rest of the line may all be the value.
      ['x, password: "not closed\nnext', `x, password: "${BAR}\nnext`],
    ] as const) {
      expect(plain(text)).toBe(expected);
    }
  });

  test("a URL password that holds an @ or a slash is masked whole", () => {
    for (const [text, expected] of [
      ["mysql://app:p@ss@localhost/db", `mysql://app:${BAR}@localhost/db`],
      ["https://u:a@b@c@host.nl/x", `https://u:${BAR}@host.nl/x`],
      ["postgres://app:p/ss@db/x", `postgres://app:${BAR}@db/x`],
      ["http://localhost:8080/@scope/pkg", "http://localhost:8080/@scope/pkg"],
    ] as const) {
      expect(plain(text)).toBe(expected);
    }
  });
});

describe("second security review", () => {
  test("a secret nested in the value of a harmless name is masked", () => {
    for (const [text, expected] of [
      ['x key: "the password: hunter2" ok', `x key: "the password: ${BAR}" ok`],
      ["x token: password: hunter2", `x token: password: ${BAR}`],
      ["KEY='password=hunter2 now'", `KEY='password=${BAR} now'`],
      ['token_type="a password=hunter2 b"', `token_type="a password=${BAR} b"`],
      ["| Token | Password | hunter2 |", `| Token | Password | ${BAR} |`],
      ["<key><password>hunter2</password></key>", `<key><password>${BAR}</password></key>`],
    ] as const) {
      expect(plain(text)).toBe(expected);
    }
  });

  test("a phone number that runs into a UUID is masked", () => {
    const masked = plain("+31612345678 3012abcd-0000-1000-8000-00805f9b34fb");
    expect(masked).toContain(BAR);
    expect(masked).not.toContain("612345678");
  });

  test("a URL password of any length or form is masked to the last @", () => {
    const long = "a1".repeat(3_000);

    for (const [text, expected] of [
      [`mysql://app:${long}@host/db`, `mysql://app:${BAR}@host/db`],
      ["mysql://app:p@ss/word@host/db", `mysql://app:${BAR}@host/db`],
      ["mysql://app:p/a@ss@host/db", `mysql://app:${BAR}@host/db`],
      ["mysql://app:1234/x@host/db", `mysql://app:${BAR}@host/db`],
      ["http://a.nl/x,mysql://u:pw1@h/db", `http://a.nl/x,mysql://u:${BAR}@h/db`],
      ["https://host.nl:443/x?mail=y@z", "https://host.nl:443/x?mail=y@z"],
      ["http://localhost:8080 and x@y", "http://localhost:8080 and x@y"],
    ] as const) {
      expect(plain(text)).toBe(expected);
    }
  });
});

describe("third security review", () => {
  test("a URL password that starts with digits is no port", () => {
    for (const password of ["2024#x", "12?x", "8080"]) {
      expect(plain(`https://u:${password}@localhost/`)).toBe(
        `https://u:${BAR}@localhost/`,
      );
    }
  });

  test("a quote that may open or close a value never shows the next secret", () => {
    // Which quote opens is a guess, so more than the secret may be hidden.
    for (const text of [
      'KEY="Password=" DB_PASSWORD="hunter2 x"',
      "KEY='Password=' DB_PASSWORD='hunter2 x'",
      '"KEY=" DB_PASSWORD="hunter2 x"',
      '"password=" DB_PASSWORD="hunter2 x"',
      '"key: " password: "hunter2 x"',
      'key: "Password: " password: "hunter2 x"',
      '{"key": "password=", "password": "hunter2 x"}',
      '--key-name "--password " --password "hunter2 x"',
      "echo \"token='\" password='hunter2 x'",
      "| Key | `DB_PASSWORD` | hunter2 x |",
      '| Key | "password" | "hunter2 x" |',
    ]) {
      expect(plain(text)).not.toContain("hunter2");
      expect(plain(text)).not.toContain(" x");
    }

    expect(plain("| Key | `DB_PASSWORD` | hunter2 |")).toBe(
      `| Key | \`DB_PASSWORD\` | ${BAR} |`,
    );
    // The usual forms keep all around the value.
    expect(plain('A_KEY="a b" DB_PASSWORD="c d" NAME="e"')).toBe(
      `A_KEY="${BAR}" DB_PASSWORD="${BAR}" NAME="e"`,
    );
  });

  for (const part of ["key=", "monkey=", "key=key='", "--key key=", "key: 'key=\"", "'key':'\"key\":"]) {
    test(`text built to make the search slow is masked, and quickly: ${part}`, () => {
      const text = `${part.repeat(200_000 / part.length)} password=hunter2`;
      let masked = "";
      const time = quickest(() => {
        masked = plain(text);
      });
      expect(masked).not.toContain("hunter2");
      expect(time).toBeLessThan(SLOW_MS);
    });
  }

  test("ordinary long text is not masked whole", () => {
    const code = "<a key=x href=y>monkey = 1; tokens: 5</a>\n".repeat(5_000);
    expect(plain(code)).toBe(code);
  });
});

test("a secret stays masked whatever stands around it on the line", () => {
  // A fixed series, so a failure can be repeated.
  let state = 7;
  const pick = (items: readonly string[]): string => {
    state = (state * 48_271) % 2_147_483_647;

    return items[Math.floor(state / 256) % items.length] ?? "";
  };
  const secret = "Zq7hunter2";
  const notations = [
    `DB_PASSWORD="${secret} x"`,
    `DB_PASSWORD='${secret}'`,
    `DB_PASSWORD=${secret}`,
    `"password": "${secret}"`,
    `'password' => '${secret}'`,
    `--password ${secret}`,
    `define('DB_PASSWORD', '${secret}')`,
    `<password>${secret}</password>`,
    `password: ${secret}`,
    `| password | ${secret} |`,
    `mysql://app:${secret}@host/db`,
    `Bearer ${secret}`,
  ];
  const around = [
    "key", "KEY=", "token:", "tokens", "password=", "Password: ", '"', "'",
    "`", " ", ", ", "|", " | ", "=", "=>", ":", "{", "}", "(", ")", "--key ",
    "--password ", "<key>", '\\"', "12", "https://", "mysql://u:", "@h", "/",
    "-", "\n", "define('KEY', ", "**", "0612345678",
  ];

  for (let i = 0; i < 4_000; i += 1) {
    const before = [1, 2, 3, 4].map(() => pick(around)).join("");
    const after = [1, 2].map(() => pick(around)).join("");
    const text = `${before} ${pick(notations)} ${after}`;
    const masked = plain(text);

    // Said with the text, as the bar alone would not tell what went wrong.
    expect(masked.includes(secret) ? text : "").toBe("");
  }
});

test("curl and mysql passwords are found anywhere in the command", () => {
  const long = "a1".repeat(300);

  for (const text of [
    'curl -H "Accept: a;b" -u app:hunter2 https://x.nl',
    `curl -H "Authorization: Bearer ${long}" -u app:hunter2 https://x.nl`,
    "curl -d 'a=1&b=2|3' --user=app:hunter2 https://x.nl",
    "curl https://x.nl \\\n  -H 'A: b' \\\n  -u app:hunter2",
    "curl -d '{\n\"a\": 1\n}' -u app:hunter2",
    'curl -u "app:my hunter2" https://x.nl',
    "curl -sSu app:hunter2 https://x.nl",
    'curl --user="app:my hunter2" https://x.nl',
    "curl -u 'app:my hunter2' https://x.nl",
    "curl -u \\\n  app:hunter2 https://x.nl",
    `curl -u app:a"b hunter2" https://x.nl`,
    // Quotes and spaces, escaped the ways a shell knows.
    'mysql -p"a\\" hunter2" shop',
    "mysql -pa\\ hunter2 shop",
    "mysql -p'a'\\'' hunter2' shop",
    'curl -u "app:a\\" hunter2" https://x.nl',
    "curl -u app:a\\ hunter2 https://x.nl",
    "curl -u 'app:a'\\'' hunter2' https://x.nl",
    'curl -u "app":"a hunter2" https://x.nl',
    'curl -u "app:never closed hunter2',
    "curl -uapp:hunter2 https://x.nl",
    "mysql --password='x;y' -phunter2 shop",
    `mysql --init-command="${long}" -phunter2 shop`,
    "mysqldump -u app -p'my hunter2' shop",
    'mysql -phun"ter2 hunter2" shop',
    "mysql -p'never closed hunter2",
  ]) {
    expect(plain(text)).not.toContain("hunter2");
  }

  expect(plain('curl -u "app:two words" https://x.nl')).toBe(
    `curl -u "app:${BAR}" https://x.nl`,
  );
  expect(plain("curl -u app:hunter2 https://x.nl")).toBe(
    `curl -u app:${BAR} https://x.nl`,
  );
  expect(plain("mysql -u app -phunter2 shop")).toBe(
    `mysql -u app -p${BAR} shop`,
  );

  for (const text of [
    "mysql -u app -p shop",
    "mysql shop; mkdir -p src/hooks",
    "curl https://x.nl | sort -u",
    "mysql docs\nls -la",
  ]) {
    expect(plain(text)).toBe(text);
  }
});

test("a value is masked to its end, however it is quoted", () => {
  for (const text of [
    'DB_PASSWORD="cut off hunter2',
    "DB_PASSWORD='cut off hunter2",
    'DB_PASSWORD="a\\" hunter2" run',
    "DB_PASSWORD=a\\ hunter2 run",
    `DB_PASSWORD='a'"b hunter2" run`,
    "DB_PASSWORD=a&hunter2",
    "DB_PASSWORD=a`hunter2",
    'tool --password "a\\" hunter2" go',
    'tool --password "cut off hunter2',
    'tool --password="cut off hunter2',
    'password: "cut off #hunter2',
    'password: "a\\" #hunter2"',
    "password: a#hunter2",
    'see password: "a\\" hunter2" ok',
  ]) {
    expect(plain(text)).not.toContain("hunter2");
  }

  // What stands around the value stays, in the usual forms.
  for (const [text, expected] of [
    ['curl -d "password=hunter2" https://x.nl', `curl -d "password=${BAR}" https://x.nl`],
    ["curl -d 'token=hunter2&x=1' -H 'a: b'", `curl -d 'token=${BAR}&x=1' -H 'a: b'`],
    ["set `API_KEY=hunter2` first", `set \`API_KEY=${BAR}\` first`],
    ["password: hunter2 # the old one", `password: ${BAR} # the old one`],
    ['password: "hunter2" # old', `password: "${BAR}" # old`],
    ['PASSWORD="hunter2" NAME="x"', `PASSWORD="${BAR}" NAME="x"`],
  ] as const) {
    expect(plain(text)).toBe(expected);
  }
});

test("an escaped backslash does not escape the quote after it", () => {
  for (const mark of ['"', "'"]) {
    for (const value of [`a\\\\${mark}my hunter2${mark}`, `\\\\${mark}my hunter2${mark}`, `a\\\\\\\\${mark}my hunter2`]) {
      for (const text of [
        `DB_PASSWORD=${value} run`,
        `tool --password ${value} run`,
        `mysql -p${value} shop`,
        `curl -u app:${value} https://x.nl`,
      ]) {
        expect(plain(text)).not.toContain("hunter2");
      }
    }
  }
});

test("an apostrophe or quote earlier on the line does not end a value early", () => {
  for (const before of ["don't set ", "the users' ", "it's 5 o' clock: "]) {
    for (const value of ["\\\\'!a hunter2'", "\\\\\\\\' hunter2'", "'!a hunter2'"]) {
      expect(plain(`${before}DB_PASSWORD=${value} here`)).not.toContain("hunter2");
      expect(plain(`${before}tool --password ${value} here`)).not.toContain("hunter2");
    }
  }

  // An apostrophe inside a word opens nothing, so this quote is the value's.
  expect(plain("don't set DB_PASSWORD=a'!a hunter2' here")).not.toContain("hunter2");
  // A real quote around the whole still ends the value.
  expect(plain("run -e 'DB_PASSWORD=abc' -e 'X=1'")).toBe(`run -e 'DB_PASSWORD=${BAR}' -e 'X=1'`);
});

test("quotes inside quotes and stray apostrophes hide no less", () => {
  for (const text of [
    "don't set DB_PASSWORD='!a hunter2' here",
    "don't set DB_PASSWORD=' hunter2' here",
    'say "x DB_PASSWORD="- hunter2" y',
    "key=hunter2abcd&amp;x=1",
    "KEY=hunter2abcd&& run",
    `"https://x.nl/${"a".repeat(320)}?key=hunter2abcd" and more`,
    'ssh h "curl -u \\"app:my hunter2\\" https://x.nl"',
    'ssh h "mysql -p\\"my hunter2\\" shop"',
    'ssh h "DB_PASSWORD=\\"my hunter2\\" run"',
    'ssh h "tool --password \\"my hunter2\\" run"',
    'ssh h "tool --password my\\\\ hunter2 run"',
    'ssh h "mysql -pmy\\\\ hunter2 shop"',
    'ssh h "tool --password=\\" hunter2 cut off',
    'ssh h "mysql -p\\" hunter2 cut off',
    'ssh h "curl -u app:\\" hunter2 cut off',
  ]) {
    expect(plain(text)).not.toContain("hunter2");
  }
});
