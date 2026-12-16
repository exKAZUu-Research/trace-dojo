import { useImmer } from 'use-immer';

import { SqlTable } from '@/components/molecules/SqlTable';
import { Button, Heading, HStack, Input, SimpleGrid, Text, VStack } from '@/infrastructures/useClient/chakra';
import { type ColumnId, columnSql, type StepTable } from '@/problems/sql/steps/columns';
import { keptRows, stepTablesMatch } from '@/problems/sql/steps/compare';
import {
  groupRows,
  type JoinedRow,
  joinRows,
  type SelectedCell,
  selectRows,
  typedCellMatches,
} from '@/problems/sql/steps/operations';
import type { SqlStep, SqlStepPlan } from '@/problems/sql/steps/plan';
import { itemLabel, itemsEqual, type SelectItem } from '@/problems/sql/steps/selectItems';
import type { SqlCell, SqlTableContents } from '@/sql/execute';

import { ColumnToggles } from './ColumnToggles';
import { PartButton } from './PartButton';
import { SelectItemsPicker } from './SelectItemsPicker';
import { shortColumnNames, StepTableView } from './StepFrame';

interface OperationProps {
  step: SqlStep;
  plan: SqlStepPlan;
  initialTables: readonly SqlTableContents[];
  /** Takes `undefined` when the table that learners made is right, or what was wrong. */
  onSubmit: (mistake: string | undefined) => void;
}

const WRONG_TABLE = '不正解です。この句の後の表と違います。SQL の赤い枠の部分をもう一度読んで、直しましょう。';

/** What learners do to the table before a clause to make the table after it. */
export const ChoosingOperation: React.FC<OperationProps> = (props) => {
  switch (props.step.clause) {
    case 'from': {
      return <RowJoining {...props} />;
    }
    case 'where':
    case 'having':
    case 'distinct':
    case 'limit': {
      return <RowRemoval {...props} />;
    }
    case 'groupBy': {
      return <RowGrouping {...props} />;
    }
    case 'select': {
      return <ColumnSelection {...props} />;
    }
    case 'orderBy': {
      return <RowOrdering {...props} />;
    }
  }
};

const RowJoining: React.FC<OperationProps> = ({ step, plan: { sources }, initialTables, onSubmit }) => {
  const [picked, setPicked] = useImmer<Record<number, number | 'none'>>({});
  const [joined, setJoined] = useImmer<JoinedRow[]>([]);

  const pick = (source: number, row: number | 'none'): void => {
    const next = { ...picked, [source]: row };
    if (picked[source] === row) delete next[source];
    if (Object.keys(next).length < sources.length) {
      setPicked(next);
      return;
    }
    setPicked({});
    setJoined((draft) => {
      draft.push(
        sources.map((_, index) => {
          const row = next[index];
          return row === 'none' ? undefined : row;
        })
      );
    });
  };
  const table = joinRows(joined, sources, initialTables);

  return (
    <>
      <SimpleGrid columns={{ base: 1, lg: Math.min(3, sources.length) }} gap={4}>
        {sources.map(({ table: name, columns }, source) => (
          <VStack key={name} align="stretch" spacing={2}>
            <SqlTable
              columns={columns}
              name={name}
              rowButton={(row) => ({
                label: '選ぶ',
                isPressed: picked[source] === row,
                onPress: () => pick(source, row),
              })}
              rows={initialTables.find((candidate) => candidate.name === name)?.rows ?? []}
            />
            {source > 0 && (
              <PartButton
                alignSelf="flex-start"
                aria-pressed={picked[source] === 'none'}
                isSelected={picked[source] === 'none'}
                size="xs"
                onClick={() => pick(source, 'none')}
              >
                つながる行がない（NULL にする）
              </PartButton>
            )}
          </VStack>
        ))}
      </SimpleGrid>
      <Heading as="h4" size="xs">
        つないだ表（行を押すと外れます）
      </Heading>
      <SqlTable
        columns={table.columns}
        rowButton={(row) => ({
          label: '外す',
          onPress: () =>
            setJoined((draft) => {
              draft.splice(row, 1);
            }),
        })}
        rows={table.rows.map(({ cells }) => cells)}
      />
      <SubmitButton step={step} table={table} onSubmit={onSubmit} />
    </>
  );
};

const RowRemoval: React.FC<OperationProps> = ({ step, onSubmit }) => {
  const [removed, setRemoved] = useImmer<number[]>([]);
  const rows = keptRows(step.before);
  // HAVING drops whole groups, which are told apart by their number, and the other clauses drop rows.
  const targetOf = (row: number): number => (step.clause === 'having' ? (rows[row].group ?? 0) : row);
  const table: StepTable = {
    clause: step.clause,
    columns: step.before.columns,
    rows: rows.map((row, index) => (removed.includes(targetOf(index)) ? { ...row, removed: true } : row)),
  };
  return (
    <>
      <SqlTable
        columns={shortColumnNames(table.columns)}
        marks={table.rows}
        rowButton={(row) => {
          const target = targetOf(row);
          const isRemoved = removed.includes(target);
          return {
            label: isRemoved ? '戻す' : '取り除く',
            isPressed: isRemoved,
            onPress: () => setRemoved(isRemoved ? removed.filter((other) => other !== target) : [...removed, target]),
          };
        }}
        rows={table.rows.map(({ cells }) => cells)}
      />
      <SubmitButton step={step} table={table} onSubmit={onSubmit} />
    </>
  );
};

const RowGrouping: React.FC<OperationProps> = ({ step, plan: { sources }, onSubmit }) => {
  const [columns, setColumns] = useImmer<ColumnId[]>([]);
  const table = groupRows(step, columns);
  return (
    <>
      <ColumnToggles selected={columns} sources={sources} onChange={setColumns} />
      <StepTableView table={table} />
      <SubmitButton isDisabled={columns.length === 0} step={step} table={table} onSubmit={onSubmit} />
    </>
  );
};

const ColumnSelection: React.FC<OperationProps> = ({ step, plan: { sources, selected }, onSubmit }) => {
  const [items, setItems] = useImmer<SelectItem[]>([]);
  const [typed, setTyped] = useImmer<Record<string, string>>({});
  const rows = selectRows(step, items);
  const typedAt = (row: number, column: number): string => typed[`${row}/${column}`] ?? '';

  const submit = (): void => {
    if (items.length !== selected.length || items.some((item, index) => !itemsEqual(item, selected[index]))) {
      onSubmit('不正解です。取り出す列が違います。SELECT 句に書かれた列と、その順番を確かめましょう。');
      return;
    }
    const matches = rows.every((cells, row) =>
      cells.every(
        ({ kind }, column) =>
          kind !== 'typed' || typedCellMatches(typedAt(row, column), step.after.rows[row].cells[column])
      )
    );
    onSubmit(
      matches ? undefined : '不正解です。集計した値に誤りがあります。集計する前の表の行を見て、計算し直しましょう。'
    );
  };

  return (
    <>
      {items.some(({ kind }) => kind === 'aggregate') && (
        <>
          <Heading as="h4" size="xs">
            集計する前の表
          </Heading>
          <StepTableView table={{ ...step.before, rows: keptRows(step.before) }} />
        </>
      )}
      <SelectItemsPicker
        items={items}
        sources={sources}
        onChange={(next) => {
          setItems(next);
          // The cells of a removed column would otherwise pass to the column that takes its place.
          if (next.length < items.length) setTyped({});
        }}
      />
      {items.length > 0 && (
        <SqlTable
          columns={items.map((item) => itemLabel(item, sources))}
          marks={rows.map((_, index) => ({ group: groupNumberOf(step, index) }))}
          renderCell={(row, column) => {
            const cell = rows[row][column];
            if (cell.kind === 'value') return;
            if (cell.kind === 'ambiguous') return <AmbiguousCell />;
            return (
              <Input
                aria-label={`${row + 1} 行目の ${itemLabel(items[column], sources)}`}
                bg="white"
                size="xs"
                value={typedAt(row, column)}
                w={24}
                onChange={({ target: { value } }) =>
                  setTyped((draft) => {
                    draft[`${row}/${column}`] = value;
                  })
                }
              />
            );
          }}
          rows={rows.map((cells) => cells.map(valueOf))}
        />
      )}
      <Button alignSelf="flex-start" colorScheme="brand" isDisabled={items.length === 0} onClick={submit}>
        提出
      </Button>
    </>
  );
};

const AmbiguousCell: React.FC = () => (
  <Text as="span" color="red.600" fontSize="xs">
    グループの中で値が 1 つに決まりません
  </Text>
);

const RowOrdering: React.FC<OperationProps> = ({ step, plan, onSubmit }) => {
  const [order, setOrder] = useImmer<number[]>([]);
  const rows = keptRows(step.before);
  const table: StepTable = {
    clause: step.clause,
    columns: step.after.columns,
    rows: order.map((index) => rows[index]),
  };
  const { sources, hiddenSortKeys } = plan;
  const hiddenCells = hiddenSortKeyCells(plan);
  return (
    <>
      {hiddenSortKeys.length > 0 && (
        <Text color="gray.600" fontSize="sm">
          右端の {hiddenSortKeys.map((column) => columnSql(column, sources)).join('、')}{' '}
          は、並べ替えの基準にする列です。SELECT 句にないので、結果の表には出ません。
        </Text>
      )}
      <SqlTable
        columns={[...step.before.columns, ...hiddenSortKeys.map((column) => columnSql(column, sources))]}
        rowButton={(row) => {
          const position = order.indexOf(row);
          return {
            label: position === -1 ? '選ぶ' : `${position + 1} 番目`,
            isPressed: position !== -1,
            onPress: () => setOrder(position === -1 ? [...order, row] : order.filter((other) => other !== row)),
          };
        }}
        rows={rows.map(({ cells }, row) => [...cells, ...(hiddenCells[row] ?? [])])}
      />
      <Heading as="h4" size="xs">
        並べ替えた表
      </Heading>
      <StepTableView table={table} />
      <HStack spacing={3}>
        <SubmitButton isDisabled={order.length < rows.length} step={step} table={table} onSubmit={onSubmit} />
        <Button isDisabled={order.length === 0} variant="ghost" onClick={() => setOrder([])}>
          選び直す
        </Button>
      </HStack>
    </>
  );
};

interface SubmitButtonProps extends Pick<OperationProps, 'step' | 'onSubmit'> {
  /** The table that learners made. */
  table: StepTable;
  isDisabled?: boolean;
}

const SubmitButton: React.FC<SubmitButtonProps> = ({ step, table, isDisabled, onSubmit }) => (
  <Button
    alignSelf="flex-start"
    colorScheme="brand"
    isDisabled={isDisabled}
    onClick={() => onSubmit(stepTablesMatch(step.after, table) ? undefined : WRONG_TABLE)}
  >
    提出
  </Button>
);

/** The number of the group that a row of the result sums up, which gives the row its group's color. */
function groupNumberOf({ before }: SqlStep, row: number): number | undefined {
  return [...new Set(keptRows(before).map(({ group }) => group))][row];
}

/** For each row of the result, its values of the sort keys that it lacks. */
function hiddenSortKeyCells({ steps, hiddenSortKeys }: SqlStepPlan): SqlCell[][] {
  const select = steps.find(({ clause }) => clause === 'select');
  if (!select || hiddenSortKeys.length === 0) return [];
  return selectRows(
    select,
    hiddenSortKeys.map((column) => ({ kind: 'column', column }))
  ).map((cells) => cells.map(valueOf));
}

function valueOf(cell: SelectedCell): SqlCell {
  return cell.kind === 'value' ? cell.value : '';
}
