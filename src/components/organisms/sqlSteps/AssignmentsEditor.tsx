import { Button, HStack, Input, Select, Text, VStack } from '@/infrastructures/useClient/chakra';
import { ARITHMETIC, type Arithmetic, type Assignment, emptyAssignment } from '@/problems/sql/steps/assembly';
import { type ColumnId, columnIdsOf, columnSql, type SqlSource } from '@/problems/sql/steps/columns';

import { ChoiceSelect } from './ChoiceSelect';

const ARITHMETIC_LABELS: Record<Arithmetic, string> = {
  '+': '+ 足す',
  '-': '- 引く',
  '*': '* かける',
  '/': '/ 割る',
};

/** Stands for a new value that learners type as it is, without a column to compute it from. */
const VALUE_ONLY = '';

interface Props {
  sources: readonly SqlSource[];
  assignments: Assignment[];
  onChange: (assignments: Assignment[]) => void;
}

/** Picks the columns that `SET` changes and their new values. */
export const AssignmentsEditor: React.FC<Props> = ({ sources, assignments, onChange }) => {
  const columns = columnIdsOf(sources);
  const columnOf = (value: string): ColumnId | undefined => columns.find((column) => column === value);
  const columnOptions = columns.map((column) => (
    <option key={column} value={column}>
      {columnSql(column, sources)}
    </option>
  ));
  return (
    <VStack align="stretch" spacing={2}>
      {assignments.map((assignment, index) => {
        const update = (parts: Partial<Assignment>): void =>
          onChange(assignments.with(index, { ...assignment, ...parts }));
        return (
          <HStack key={index} flexWrap="wrap" spacing={2}>
            <Select
              aria-label="書き換える列"
              bg="white"
              fontFamily="mono"
              placeholder={assignment.column ? undefined : '列を選ぶ'}
              size="sm"
              value={assignment.column ?? ''}
              w="auto"
              onChange={({ target: { value } }) => update({ column: columnOf(value) })}
            >
              {columnOptions}
            </Select>
            <Text fontFamily="mono" fontSize="sm">
              =
            </Text>
            <Select
              aria-label="計算のもとにする列"
              bg="white"
              fontFamily="mono"
              size="sm"
              value={assignment.operand ?? VALUE_ONLY}
              w="auto"
              onChange={({ target: { value } }) => update({ operand: columnOf(value) })}
            >
              <option value={VALUE_ONLY}>値だけ</option>
              {columnOptions}
            </Select>
            {assignment.operand && (
              <ChoiceSelect
                label="計算のしかた"
                labels={ARITHMETIC_LABELS}
                options={ARITHMETIC}
                value={assignment.operator}
                onChange={(operator) => update({ operator })}
              />
            )}
            <Input
              aria-label="値"
              bg="white"
              placeholder="値"
              size="sm"
              value={assignment.value}
              w={28}
              onChange={({ target: { value } }) => update({ value })}
            />
            {assignments.length > 1 && (
              <Button
                size="xs"
                variant="ghost"
                onClick={() => onChange(assignments.filter((_, other) => other !== index))}
              >
                外す
              </Button>
            )}
          </HStack>
        );
      })}
      <Button
        alignSelf="flex-start"
        size="sm"
        variant="outline"
        onClick={() => onChange([...assignments, emptyAssignment()])}
      >
        ＋ 列を追加
      </Button>
    </VStack>
  );
};
