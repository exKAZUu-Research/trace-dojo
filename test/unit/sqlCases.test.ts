import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, test } from 'vitest';
import { z } from 'zod';

import type { SqlDialectName } from '../../src/sql/dialects';
import { expectRecordedOutcome, recordedQuery } from '../helpers/sqlRecordedCases';

// Each fixture holds the queries that the four real databases ran from the same SQL with the same result, and each
// database's recorded outcome, copied unedited. Column names differ by database, so only their number is compared.
const FIXTURES_DIR = 'test/fixtures/sqlCases';
const DIALECTS = ['sqlite', 'postgresql', 'mysql', 'oracle'] as const satisfies readonly SqlDialectName[];

// Queries that the four databases happen to agree on but this runtime does not support, with the reason. Each is
// expected to fail, so that supporting it later shows here.
const UNSUPPORTED = new Map([
  [
    'stage1/distinct/ALL (postgresql)',
    'The PostgreSQL grammar does not parse SELECT ALL, which only restates the default.',
  ],
]);

const fixture = z.object({
  setup: z.string(),
  queries: z.array(z.object({ name: z.string(), dialects: z.record(z.enum(DIALECTS), recordedQuery) })),
});

for (const stage of readdirSync(FIXTURES_DIR).toSorted()) {
  describe(stage, () => {
    for (const file of readdirSync(path.join(FIXTURES_DIR, stage)).toSorted()) {
      const { setup, queries } = fixture.parse(JSON.parse(readFileSync(path.join(FIXTURES_DIR, stage, file), 'utf8')));
      const caseName = file.replace(/\.json$/, '');
      describe(caseName, () => {
        for (const { name, dialects } of queries) {
          for (const dialect of DIALECTS) {
            const title = `${name} (${dialect})`;
            const unsupported =
              UNSUPPORTED.has(`${stage}/${caseName}/${name}`) || UNSUPPORTED.has(`${stage}/${caseName}/${title}`);
            (unsupported ? test.fails : test)(title, async () => {
              await expectRecordedOutcome(dialect, setup, dialects[dialect], { columnNames: false });
            });
          }
        }
      });
    }
  });
}
