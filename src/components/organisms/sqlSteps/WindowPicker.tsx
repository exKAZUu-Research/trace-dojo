import { HStack, Select } from '@/infrastructures/useClient/chakra';
import { columnIdsOf, columnSql, type SqlSource } from '@/problems/sql/steps/columns';
import { AGGREGATES, type SelectItem, WINDOW_FUNCTIONS, type WindowFunction } from '@/problems/sql/steps/selectItems';

type WindowItem = Extract<SelectItem, { kind: 'window' }>;

/** Stands for the `*` of `COUNT(*)` among the columns. */
const EVERY_ROW = '*';

interface Props {
  sources: readonly SqlSource[];
  item: WindowItem;
  onChange: (item: WindowItem) => void;
}

/** Picks a window function and, for an aggregate, its column. */
export const WindowPicker: React.FC<Props> = ({ sources, item, onChange }) => {
  const columns = columnIdsOf(sources);
  const aggregates = Object.hasOwn(AGGREGATES, item.function);
  return (
    <HStack spacing={2}>
      <Select
        aria-label="ウィンドウ関数"
        bg="white"
        size="sm"
        value={item.function}
        w="auto"
        onChange={({ target: { value } }) => {
          const name = Object.keys(WINDOW_FUNCTIONS).find(
            (candidate): candidate is WindowFunction => candidate === value
          );
          if (!name) return;
          const column = !Object.hasOwn(AGGREGATES, name) || name === 'COUNT' ? undefined : (item.column ?? columns[0]);
          onChange({ kind: 'window', function: name, column });
        }}
      >
        {Object.entries(WINDOW_FUNCTIONS).map(([name, label]) => (
          <option key={name} value={name}>
            {label}（{name}）
          </option>
        ))}
      </Select>
      {aggregates && (
        <Select
          aria-label="ウィンドウ関数の列"
          bg="white"
          fontFamily="mono"
          size="sm"
          value={item.column ?? EVERY_ROW}
          w="auto"
          onChange={({ target: { value } }) =>
            onChange({ ...item, column: columns.find((candidate) => candidate === value) })
          }
        >
          {item.function === 'COUNT' && <option value={EVERY_ROW}>*（すべての行）</option>}
          {columns.map((column) => (
            <option key={column} value={column}>
              {columnSql(column, sources)}
            </option>
          ))}
        </Select>
      )}
    </HStack>
  );
};
