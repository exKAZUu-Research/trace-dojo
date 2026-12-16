import { Button, HStack } from '@/infrastructures/useClient/chakra';
import { type ColumnId, columnIdsOf, columnSql, type SqlSource } from '@/problems/sql/steps/columns';

interface Props {
  sources: readonly SqlSource[];
  selected: readonly ColumnId[];
  onChange: (selected: ColumnId[]) => void;
}

/** The columns to group rows by, in the order that learners press them. */
export const ColumnToggles: React.FC<Props> = ({ sources, selected, onChange }) => (
  <HStack aria-label="グループの基準にする列" as="fieldset" flexWrap="wrap" spacing={2}>
    {columnIdsOf(sources).map((column) => {
      const isSelected = selected.includes(column);
      return (
        <Button
          key={column}
          aria-pressed={isSelected}
          colorScheme={isSelected ? 'brand' : undefined}
          fontFamily="mono"
          size="sm"
          variant={isSelected ? 'solid' : 'outline'}
          onClick={() => onChange(isSelected ? selected.filter((other) => other !== column) : [...selected, column])}
        >
          {columnSql(column, sources)}
        </Button>
      );
    })}
  </HStack>
);
