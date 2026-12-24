import { useState } from 'react';
import { useImmer } from 'use-immer';

import { SqlCellValue, SqlTable } from '@/components/molecules/SqlTable';
import { Button, Heading, HStack, Input, SimpleGrid, Text, VStack } from '@/infrastructures/useClient/chakra';
import { type ColumnId, columnSql, type StepRow, type StepTable } from '@/problems/sql/steps/columns';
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
export const ChoosingOperation: React.FC<OperationProps> = ({ step, plan, initialTables, onSubmit }) => {
  // A step of SQL of several queries works with the tables, the columns and the other steps of its own query.
  const props: OperationProps = {
    step,
    plan: step.query ? { ...plan, ...step.query, steps: plan.steps.filter(({ part }) => part === step.part) } : plan,
    initialTables: step.query?.tables ?? initialTables,
    onSubmit,
  };
  switch (step.clause) {
    case 'from': {
      return <RowJoining {...props} />;
    }
    case 'where':
    case 'exists':
    case 'having':
    case 'distinct':
    case 'limit':
    case 'delete': {
      return <RowRemoval {...props} />;
    }
    case 'targets': {
      return <RowTargeting {...props} />;
    }
    case 'set': {
      return <ValueRewriting {...props} />;
    }
    case 'groupBy':
    case 'partitionBy': {
      return <RowGrouping {...props} />;
    }
    case 'select':
    case 'firstSelect':
    case 'secondSelect': {
      return <ColumnSelection {...props} />;
    }
    case 'setOperation': {
      return <RowCombining {...props} />;
    }
    case 'endTransaction': {
      return <TransactionEnding {...props} />;
    }
    case 'orderBy':
    case 'windowOrder': {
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
  const rows = keptRows(step.before);
  return (
    <RowToggling
      labels={['取り除く', '戻す']}
      mark={{ removed: true }}
      rows={rows}
      step={step}
      // HAVING drops whole groups, which are told apart by their number, and the other clauses drop rows.
      targetOf={(row) => (step.clause === 'having' ? (rows[row].group ?? 0) : row)}
      onSubmit={onSubmit}
    />
  );
};

const RowTargeting: React.FC<OperationProps> = ({ step, onSubmit }) => (
  <RowToggling
    labels={['選ぶ', '選んだ']}
    mark={{ targeted: true }}
    rows={step.before.rows}
    step={step}
    targetOf={(row) => row}
    onSubmit={onSubmit}
  />
);

interface RowTogglingProps extends Pick<OperationProps, 'step' | 'onSubmit'> {
  rows: StepRow[];
  /** What pressing a row marks it with. */
  mark: Pick<StepRow, 'removed' | 'targeted'>;
  /** The labels of a row's button before and after it is pressed. */
  labels: [string, string];
  /** What pressing a row toggles: the row, or a group that it belongs to. */
  targetOf: (row: number) => number;
}

const RowToggling: React.FC<RowTogglingProps> = ({ step, rows, mark, labels, targetOf, onSubmit }) => {
  const [toggled, setToggled] = useImmer<number[]>([]);
  const table: StepTable = {
    clause: step.clause,
    columns: step.before.columns,
    rows: rows.map((row, index) => (toggled.includes(targetOf(index)) ? { ...row, ...mark } : row)),
  };
  return (
    <>
      <SqlTable
        columns={shortColumnNames(table.columns)}
        marks={table.rows}
        rowButton={(row) => {
          const target = targetOf(row);
          const isToggled = toggled.includes(target);
          return {
            label: labels[isToggled ? 1 : 0],
            isPressed: isToggled,
            onPress: () => setToggled(isToggled ? toggled.filter((other) => other !== target) : [...toggled, target]),
          };
        }}
        rows={table.rows.map(({ cells }) => cells)}
      />
      <SubmitButton step={step} table={table} onSubmit={onSubmit} />
    </>
  );
};

/** Learners type the values that `SET` gives the rows that `WHERE` picked, which keep their places in the table. */
const ValueRewriting: React.FC<OperationProps> = ({ step: { before, after }, plan: { assigned }, onSubmit }) => {
  const [typed, setTyped] = useImmer<Record<string, string>>({});
  const columns = new Set(assigned.map((column) => before.columns.indexOf(column)));
  const isRewritten = (row: number, column: number): boolean => !!before.rows[row].targeted && columns.has(column);
  const typedAt = (row: number, column: number): string => typed[`${row}/${column}`] ?? '';

  const submit = (): void => {
    const matches = before.rows.every((_, row) =>
      before.columns.every(
        (_, column) =>
          !isRewritten(row, column) || typedCellMatches(typedAt(row, column), after.rows[row].cells[column])
      )
    );
    onSubmit(
      matches ? undefined : '不正解です。新しい値に誤りがあります。SET 句をもう一度読んで、計算し直しましょう。'
    );
  };

  return (
    <>
      <SqlTable
        columns={shortColumnNames(before.columns)}
        marks={before.rows}
        renderCell={(row, column) =>
          isRewritten(row, column) ? (
            <HStack spacing={2}>
              <Text as="span" color="gray.500">
                <SqlCellValue cell={before.rows[row].cells[column]} /> →
              </Text>
              <Input
                aria-label={`${row + 1} 行目の ${shortColumnNames(before.columns)[column]} の新しい値`}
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
            </HStack>
          ) : undefined
        }
        rows={before.rows.map(({ cells }) => cells)}
      />
      <Button alignSelf="flex-start" colorScheme="brand" onClick={submit}>
        提出
      </Button>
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

const ColumnSelection: React.FC<OperationProps> = ({ step, plan: { sources, selected, steps }, onSubmit }) => {
  const [items, setItems] = useImmer<SelectItem[]>([]);
  const [typed, setTyped] = useImmer<Record<string, string>>({});
  const rows = selectRows(step, items);
  const typedAt = (row: number, column: number): string => typed[`${row}/${column}`] ?? '';
  const windows = selected.some(({ kind }) => kind === 'window');
  const submit = (): void => onSubmit(selectionMistake(step, selected, items, rows, typedAt));

  return (
    <>
      <ComputedFrom items={items} step={step} steps={steps} />
      <SelectItemsPicker
        items={items}
        sources={sources}
        windows={windows}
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

/** The table from which learners work out the values of the aggregates or the window function that they took. */
const ComputedFrom: React.FC<{ step: SqlStep; steps: readonly SqlStep[]; items: readonly SelectItem[] }> = ({
  step,
  steps,
  items,
}) => {
  // A window function's values come from the rows as its `OVER` grouped and ordered them.
  const over = steps.findLast(({ clause }) => clause === 'partitionBy' || clause === 'windowOrder');
  const [heading, table] = items.some(({ kind }) => kind === 'aggregate')
    ? ['集計する前の表', { ...step.before, rows: keptRows(step.before) }]
    : over && items.some(({ kind }) => kind === 'window')
      ? ['前のステップの表', over.after]
      : [];
  return (
    table && (
      <>
        <Heading as="h4" size="xs">
          {heading}
        </Heading>
        <StepTableView table={table} />
      </>
    )
  );
};

const WRONG_VALUES = {
  aggregate: '不正解です。集計した値に誤りがあります。集計する前の表の行を見て、計算し直しましょう。',
  window: '不正解です。ウィンドウ関数の値に誤りがあります。前のステップの表を見て、計算し直しましょう。',
} as const;

/** What is wrong with the columns that learners took or the values that they worked out, if anything. */
function selectionMistake(
  step: SqlStep,
  selected: readonly SelectItem[],
  items: readonly SelectItem[],
  rows: readonly SelectedCell[][],
  typedAt: (row: number, column: number) => string
): string | undefined {
  if (items.length !== selected.length || items.some((item, index) => !itemsEqual(item, selected[index]))) {
    return '不正解です。取り出す列が違います。SELECT 句に書かれた列と、その順番を確かめましょう。';
  }
  const matches = rows.every((cells, row) =>
    cells.every(
      ({ kind }, column) =>
        kind !== 'typed' || typedCellMatches(typedAt(row, column), step.after.rows[row].cells[column])
    )
  );
  if (matches) return undefined;
  return WRONG_VALUES[selected.some(({ kind }) => kind === 'window') ? 'window' : 'aggregate'];
}

/** Learners add to the result the rows of the two SELECTs that the set operation keeps. */
const RowCombining: React.FC<OperationProps> = ({ step, plan, onSubmit }) => {
  const [added, setAdded] = useImmer<[number, number][]>([]);
  const operands = plan.steps
    .filter(({ clause }) => clause === 'firstSelect' || clause === 'secondSelect')
    .map(({ after }) => after);
  const table: StepTable = {
    clause: step.clause,
    columns: step.after.columns,
    rows: added.map(([operand, row]) => ({ cells: operands[operand].rows[row].cells })),
  };
  return (
    <>
      <SimpleGrid columns={{ base: 1, lg: 2 }} gap={4}>
        {operands.map(({ columns, rows }, operand) => (
          <VStack key={operand} align="stretch" spacing={1}>
            <Text fontSize="sm">{operand === 0 ? '1つ目' : '2つ目'}の SELECT の結果</Text>
            <SqlTable
              columns={columns}
              rowButton={(row) => {
                const index = added.findIndex(([other, otherRow]) => other === operand && otherRow === row);
                return {
                  label: index === -1 ? '加える' : '加えた',
                  isPressed: index !== -1,
                  onPress: () =>
                    setAdded(index === -1 ? [...added, [operand, row]] : added.filter((_, other) => other !== index)),
                };
              }}
              rows={rows.map(({ cells }) => cells)}
            />
          </VStack>
        ))}
      </SimpleGrid>
      <Heading as="h4" size="xs">
        組み合わせた表
      </Heading>
      <StepTableView table={table} />
      <SubmitButton step={step} table={table} onSubmit={onSubmit} />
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
        columns={[
          ...shortColumnNames(step.before.columns),
          ...hiddenSortKeys.map((column) => columnSql(column, sources)),
        ]}
        marks={rows}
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

const ENDINGS = { keep: '変更を残す', undo: '変更前に戻す' } as const;

/** Learners choose whether the end of the transaction keeps the change or undoes it, which shows the table either way. */
const TransactionEnding: React.FC<OperationProps> = ({ step, plan, onSubmit }) => {
  const [ending, setEnding] = useState<keyof typeof ENDINGS>();
  const untouched = plan.steps.find(({ clause }) => clause === 'targets')?.before ?? step.before;
  const shown = ending === 'undo' ? untouched : step.before;
  const table: StepTable = {
    clause: step.clause,
    columns: shown.columns,
    rows: shown.rows.map(({ cells }) => ({ cells })),
  };
  return (
    <>
      <HStack>
        {(Object.keys(ENDINGS) as (keyof typeof ENDINGS)[]).map((key) => (
          <Button
            key={key}
            aria-pressed={ending === key}
            colorScheme="brand"
            size="sm"
            variant={ending === key ? 'solid' : 'outline'}
            onClick={() => setEnding(key)}
          >
            {ENDINGS[key]}
          </Button>
        ))}
      </HStack>
      <SqlTable
        columns={shortColumnNames(table.columns)}
        marks={ending ? undefined : step.before.rows}
        rows={table.rows.map(({ cells }) => cells)}
      />
      <SubmitButton isDisabled={!ending} step={step} table={table} onSubmit={onSubmit} />
    </>
  );
};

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
