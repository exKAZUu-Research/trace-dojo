import { HStack, Select } from '@/infrastructures/useClient/chakra';
import { columnIdsOf, columnSql, type SqlSource } from '@/problems/sql/steps/columns';
import { type Aggregate, AGGREGATES, type SelectItem } from '@/problems/sql/steps/selectItems';

/** Stands for the `*` of `COUNT(*)` among the columns. */
const EVERY_ROW = '*';

interface Props {
  sources: readonly SqlSource[];
  item: SelectItem | undefined;
  /** Whether learners can take an aggregate of a column. */
  aggregates: boolean;
  onChange: (item: SelectItem) => void;
}

/** Picks a column or, where the clause allows it, an aggregate of one. */
export const ItemPicker: React.FC<Props> = ({ sources, item, aggregates, onChange }) => {
  const columns = columnIdsOf(sources);
  const aggregate = item?.kind === 'aggregate' ? item.aggregate : undefined;
  return (
    <HStack spacing={2}>
      {aggregates && (
        <Select
          aria-label="集計のしかた"
          bg="white"
          size="sm"
          value={aggregate ?? ''}
          w="auto"
          onChange={({ target: { value } }) => onChange(itemOf(value, item?.column ?? columns[0]))}
        >
          <option value="">集計しない</option>
          {Object.entries(AGGREGATES).map(([name, label]) => (
            <option key={name} value={name}>
              {label}（{name}）
            </option>
          ))}
        </Select>
      )}
      <Select
        aria-label="列"
        bg="white"
        fontFamily="mono"
        placeholder={item ? undefined : '列を選ぶ'}
        size="sm"
        value={item ? (item.column ?? EVERY_ROW) : ''}
        w="auto"
        onChange={({ target: { value } }) => {
          const column = value === EVERY_ROW ? undefined : columns.find((candidate) => candidate === value);
          if (aggregate) onChange({ kind: 'aggregate', aggregate, column });
          else if (column) onChange({ kind: 'column', column });
        }}
      >
        {aggregate === 'COUNT' && <option value={EVERY_ROW}>*（すべての行）</option>}
        {columns.map((column) => (
          <option key={column} value={column}>
            {columnSql(column, sources)}
          </option>
        ))}
      </Select>
    </HStack>
  );
};

function itemOf(name: string, column: NonNullable<SelectItem['column']>): SelectItem {
  if (!isAggregate(name)) return { kind: 'column', column };
  return { kind: 'aggregate', aggregate: name, column: name === 'COUNT' ? undefined : column };
}

function isAggregate(name: string): name is Aggregate {
  return Object.hasOwn(AGGREGATES, name);
}
