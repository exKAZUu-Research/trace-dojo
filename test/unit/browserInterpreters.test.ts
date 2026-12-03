import type { Page } from 'playwright';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { browserReadyInterpreters, type BrowserReadyLanguage } from '../../src/interpreter/browserReadyInterpreters';
import { executeProgram, traceProgram } from '../../src/interpreter/program';
import { SAMPLE_PROGRAMS } from '../helpers/browserInterpreterSamples';
import {
  browserEngines,
  type BrowserInterpreterSession,
  openBrowserInterpreterPage,
} from '../helpers/browserInterpreterSession';

describe.each(browserEngines)('%s', (engine) => {
  let session: BrowserInterpreterSession;
  let page: Page;

  beforeAll(async () => {
    session = await openBrowserInterpreterPage('test/helpers/browserInterpreterPage.ts', 'createRunner', engine);
    ({ page } = session);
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
