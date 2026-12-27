import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { browserReadyInterpreters, type BrowserReadyLanguage } from '../../src/interpreter/browserReadyInterpreters';
import { executeProgram, traceProgram } from '../../src/interpreter/program';
import { loadSqlInterpreter, type SqlDialectName } from '../../src/sql/dialects';
import { SAMPLE_PROGRAMS } from '../helpers/browserInterpreterSamples';
import {
  browserEngines,
  type BrowserInterpreterSession,
  openBrowserInterpreterSession,
} from '../helpers/browserInterpreterSession';

const ENDLESS_RECURSION: Record<BrowserReadyLanguage, { source: string; expected: Record<string, unknown> }> = {
  bash: {
    source: 'f() { f $(( $1 + 1 )); }; f 0',
    expected: { kind: 'limitExceeded', limit: expect.stringMatching(/^(?:operations|time)$/) },
  },
  c: {
    source: 'int f(int n) { return n + f(n + 1); }\nint main(void) { return f(0); }',
    expected: { kind: 'executed', uncaughtException: expect.stringContaining('スタックオーバーフロー') },
  },
  cpp: {
    source: 'int f(int n) { return n + f(n + 1); }\nint main() { return f(0); }',
    expected: { kind: 'executed', uncaughtException: expect.stringContaining('スタックオーバーフロー') },
  },
  csharp: {
    source: 'class P { static int f(int n) { try { return n + f(n + 1); } finally {} } static void Main() { f(0); } }',
    expected: { kind: 'executed', uncaughtException: 'Stack overflow.' },
  },
  dart: {
    source: 'int f(int n) { try { return n + f(n + 1); } finally {} }\nvoid main() { f(0); }',
    expected: { kind: 'executed', uncaughtException: 'Unhandled exception:\nStack Overflow' },
  },
  go: {
    source: 'package main\nfunc f(n int) int { defer func() {}(); return n + f(n + 1) }\nfunc main() { f(0) }',
    expected: { kind: 'executed', uncaughtException: expect.stringContaining('stack overflow') },
  },
  haskell: {
    source: 'f :: Int -> Int\nf n = n + f (n + 1)\nmain = print (f 0)',
    expected: { kind: 'limitExceeded', limit: expect.stringMatching(/^(?:operations|time)$/) },
  },
  java: {
    source:
      'public class Main { static int f(int n) { try { return n + f(n + 1); } finally {} } public static void main(String[] a) { f(0); } }',
    expected: { kind: 'executed', uncaughtException: 'java.lang.StackOverflowError' },
  },
  javascript: {
    source: 'function f(n) { try { return n + f(n + 1); } finally {} }\nf(0);',
    expected: { kind: 'executed', uncaughtException: 'RangeError: Maximum call stack size exceeded' },
  },
  kotlin: {
    source: 'fun f(n: Int): Int { try { return n + f(n + 1) } finally {} }\nfun main() { f(0) }',
    expected: { kind: 'executed', uncaughtException: 'java.lang.StackOverflowError' },
  },
  php: {
    source: '<?php $f = function ($n) use (&$f) { return $n + $f($n + 1); }; $f(0);',
    expected: { kind: 'executed', uncaughtException: expect.stringContaining('Allowed memory size') },
  },
  python: {
    source: 'def f(n):\n  try:\n    return n + f(n + 1)\n  finally:\n    pass\nf(0)',
    expected: { kind: 'executed', uncaughtException: 'RecursionError: maximum recursion depth exceeded' },
  },
  ruby: {
    source: 'def f(n)\n  begin\n    n + f(n + 1)\n  ensure\n  end\nend\nf(0)',
    expected: { kind: 'executed', uncaughtException: 'stack level too deep (SystemStackError)' },
  },
  rust: {
    source: 'fn f(n: i64) -> i64 { n + f(n + 1) }\nfn main() { f(0); }',
    expected: { kind: 'executed', uncaughtException: expect.stringContaining('overflowed its stack') },
  },
  typescript: {
    source: 'function f(n: number): number { try { return n + f(n + 1); } finally {} }\nf(0);',
    expected: { kind: 'executed', uncaughtException: 'RangeError: Maximum call stack size exceeded' },
  },
  zig: {
    source: 'fn f(n: i64) i64 { return n + f(n + 1); }\npub fn main() void { _ = f(0); }',
    expected: { kind: 'executed', uncaughtException: 'Segmentation fault' },
  },
};

describe.each(browserEngines)('%s', (engine) => {
  let session: BrowserInterpreterSession;
  let page: Page;

  beforeAll(async () => {
    session = await openBrowserInterpreterSession('test/helpers/browserInterpreterPage.ts', 'createRunner', engine);
    page = await session.openPage();
  }, 120_000);

  afterAll(async () => {
    await session?.close();
  });

  test.each(Object.keys(browserReadyInterpreters) as BrowserReadyLanguage[])(
    'a browser runs and traces a %s program as Node.js does',
    async (language) => {
      const source = SAMPLE_PROGRAMS[language];
      const [execution, trace] = await page.evaluate(
        async ([language, source]) => {
          const runner = globalThis.createRunner();
          try {
            return [
              await runner.executeProgram(language, source),
              await runner.traceProgram(language, source, source),
            ] as const;
          } finally {
            runner.terminate();
          }
        },
        [language, source] as const
      );
      expect(execution).toMatchObject({ kind: 'executed' });
      expect(execution.kind === 'executed' && execution.stdout + execution.stderr).toBe('42\n');
      expect(execution).toEqual(executeProgram(language, source));
      expect(trace).toEqual(traceProgram(language, source, source));
    },
    60_000
  );

  test.each(['sqlite', 'postgresql', 'mysql', 'oracle'] satisfies SqlDialectName[])(
    'a browser runs %s SQL as Node.js does',
    async (dialect) => {
      const setups = [
        `CREATE TABLE item (id INTEGER PRIMARY KEY, name VARCHAR(10), price INTEGER);
INSERT INTO item (id, name, price) VALUES (1, 'pen', 120);
INSERT INTO item (id, name, price) VALUES (2, 'ink', 80);`,
        `CREATE TABLE item (id INTEGER PRIMARY KEY, name VARCHAR(10), price INTEGER);
INSERT INTO item (id, name, price) VALUES (1, 'cup', 300);`,
      ];
      const query = `UPDATE item SET price = price * 2 WHERE price < 100;
SELECT name, price FROM item ORDER BY price DESC;`;
      const executions = await page.evaluate(
        async ([dialect, setups, query]) => {
          const runner = globalThis.createRunner();
          try {
            return await runner.executeSql(dialect, setups, query);
          } finally {
            runner.terminate();
          }
        },
        [dialect, setups, query] as const
      );
      const interpreter = await loadSqlInterpreter(dialect);
      expect(executions).toEqual(setups.map((setup) => interpreter.execute(setup, query)));
      expect(executions.map((execution) => execution.kind)).toEqual(['executed', 'executed']);
    },
    60_000
  );

  test.each(Object.keys(browserReadyInterpreters) as BrowserReadyLanguage[])(
    'a browser worker reports unbounded %s recursion without crashing',
    async (language) => {
      const { source, expected } = ENDLESS_RECURSION[language];
      const execution = await page.evaluate(
        async ([language, source]) => {
          const runner = globalThis.createRunner();
          try {
            return await runner.executeProgram(language, source);
          } finally {
            runner.terminate();
          }
        },
        [language, source] as const
      );
      expect(execution).toMatchObject(expected);
    },
    60_000
  );

  test('PHP resolves named time-zone transitions in a browser', async () => {
    const source = `<?php
$zone = new DateTimeZone('Europe/London');
$date = new DateTime('2024-10-27 00:30', $zone);
$date->modify('+1 hour');
echo $date->format('H:i T U'), "\\n";`;
    const execution = await page.evaluate(async (source) => {
      const runner = globalThis.createRunner();
      try {
        return await runner.executeProgram('php', source);
      } finally {
        runner.terminate();
      }
    }, source);
    expect(execution).toMatchObject({ kind: 'executed', stdout: '01:30 BST 1729989000\n' });
  }, 60_000);

  test('PHP matches POSIX glob classes in a browser', async () => {
    const source = `<?php
file_put_contents('a.txt', 'x');
echo json_encode(glob('[[:alpha:]].txt'));`;
    const execution = await page.evaluate(async (source) => {
      const runner = globalThis.createRunner();
      try {
        return await runner.executeProgram('php', source);
      } finally {
        runner.terminate();
      }
    }, source);
    expect(execution).toMatchObject({ kind: 'executed', stdout: '["a.txt"]' });
  }, 60_000);

  test('Dart standard output decodes a large UTF-8 chunk after a split character', async () => {
    const program = `import 'dart:convert';
import 'dart:io';
void main() {
  final bytes = utf8.encode('あ' * 50001);
  stdout.add(bytes.sublist(0, 1));
  stdout.add(bytes.sublist(1));
}`;
    const execution = await page.evaluate(async (source) => {
      const runner = globalThis.createRunner();
      try {
        return await runner.executeProgram('dart', source);
      } finally {
        runner.terminate();
      }
    }, program);
    expect(execution).toMatchObject({
      kind: 'executed',
      uncaughtException: undefined,
    });
    expect(execution.kind === 'executed' && execution.stdout === 'あ'.repeat(50_001)).toBe(true);
  });

  test('the runner stops a program that outlasts the wall-clock limit and runs the next one', async () => {
    const endless = `public class Main {
  public static void main(String[] args) {
    while (true) {}
  }
}`;
    const [reason, execution] = await page.evaluate(
      async ([endless, sample]) => {
        const runner = globalThis.createRunner();
        try {
          const reason = await runner.executeProgram('java', endless, undefined, { timeoutMs: 1 }).then(
            () => 'finished',
            (error: unknown) => (error as { reason?: string }).reason
          );
          return [reason, await runner.executeProgram('java', sample)] as const;
        } finally {
          runner.terminate();
        }
      },
      [endless, SAMPLE_PROGRAMS.java] as const
    );
    expect(reason).toBe('timeout');
    expect(execution).toMatchObject({ kind: 'executed', stdout: '42\n' });
  }, 60_000);
});
