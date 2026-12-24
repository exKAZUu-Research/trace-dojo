import { HStack, Text, VStack } from '@/infrastructures/useClient/chakra';
import { sourceOf } from '@/problems/sql/steps/columns';
import type { SelectItem } from '@/problems/sql/steps/selectItems';
import type { SqlTableContents } from '@/sql/execute';

import { ChoiceSelect } from './ChoiceSelect';
import { SelectItemsPicker } from './SelectItemsPicker';

interface Props {
  tables: readonly SqlTableContents[];
  query: { base: string; select: SelectItem[] };
  onChange: (query: { base: string; select: SelectItem[] }) => void;
}

/** Picks the table and the columns of a SELECT that reads one table. */
export const QueryEditor: React.FC<Props> = ({ tables, query: { base, select }, onChange }) => {
  const names = tables.map(({ name }) => name);
  const table = tables.find(({ name }) => name === base);
  return (
    <VStack align="stretch" spacing={3}>
      <HStack spacing={2}>
        <Text fontFamily="mono" fontSize="sm">
          FROM
        </Text>
        <ChoiceSelect
          label="表"
          labels={Object.fromEntries(names.map((name) => [name, name]))}
          options={names}
          value={base}
          // The columns belong to the table, so they start over with another one.
          onChange={(name) => onChange({ base: name, select: [] })}
        />
      </HStack>
      <SelectItemsPicker
        items={select}
        sources={table ? [sourceOf(table)] : []}
        onChange={(items) => onChange({ base, select: items })}
      />
    </VStack>
  );
};
