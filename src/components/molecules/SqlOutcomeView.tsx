import { Code, Text, VStack } from '@/infrastructures/useClient/chakra';
import { rowsDifferences } from '@/problems/sql/differences';
import type { SqlOutcome } from '@/problems/sql/outcome';

import { SqlTable } from './SqlTable';

interface Props {
  outcome: SqlOutcome;
  /** The outcome to mark the differences from. */
  expected?: SqlOutcome;
}

export const SqlOutcomeView: React.FC<Props> = ({ outcome, expected }) => {
  if (outcome.kind === 'result') {
    const differences =
      expected?.kind === 'result'
        ? rowsDifferences(expected.table, outcome.table, {
            ordered: expected.table.ordered,
            columnNames: expected.columnNames ?? false,
          })
        : undefined;
    return <SqlTable columns={outcome.table.columns} differences={differences} rows={outcome.table.rows} />;
  }
  const expectedTables = expected?.kind === 'tables' ? expected.tables : undefined;
  const missingTables = expectedTables?.filter(({ name }) => !outcome.tables.some((table) => table.name === name));
  const extraTables = outcome.tables.filter(({ name }) => expectedTables?.every((table) => table.name !== name));
  return (
    <VStack align="stretch" spacing={4}>
      {outcome.tables.map((table) => {
        const expectedTable = expectedTables?.find(({ name }) => name === table.name);
        const differences =
          expectedTables &&
          (expectedTable
            ? rowsDifferences(expectedTable, table, { ordered: false, columnNames: true })
            : { columnsDiffer: false, cells: table.rows.map((row) => row.map(() => true)), missingRows: 0 });
        return (
          <SqlTable
            key={table.name}
            columns={table.columns}
            differences={differences}
            name={table.name}
            rows={table.rows}
          />
        );
      })}
      {extraTables?.map(({ name }) => (
        <Text key={name} color="red.600" fontSize="sm">
          表 <Code>{name}</Code> は目標の表にありません。
        </Text>
      ))}
      {missingTables?.map(({ name }) => (
        <Text key={name} color="red.600" fontSize="sm">
          表 <Code>{name}</Code> がありません。
        </Text>
      ))}
    </VStack>
  );
};
