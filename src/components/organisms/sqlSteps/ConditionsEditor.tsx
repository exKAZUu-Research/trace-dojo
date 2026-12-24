import { Button, HStack, Input, Select, Text, VStack } from '@/infrastructures/useClient/chakra';
import {
  type Condition,
  type Conditions,
  emptyCondition,
  LIST_OPERATORS,
  type Operator,
  OPERATORS,
  SINGLE_VALUE_OPERATORS,
} from '@/problems/sql/steps/assembly';
import type { SqlSource } from '@/problems/sql/steps/columns';

import { ChoiceSelect } from './ChoiceSelect';
import { ItemPicker } from './ItemPicker';

const OPERATOR_LABELS: Record<Operator, string> = {
  '=': '= 等しい',
  '<>': '<> 等しくない',
  '>': '> より大きい',
  '>=': '>= 以上',
  '<': '< より小さい',
  '<=': '<= 以下',
  BETWEEN: 'BETWEEN 範囲に入る',
  IN: 'IN どれかと等しい',
  'NOT IN': 'NOT IN どれとも等しくない',
  LIKE: 'LIKE 形が合う',
  'IS NULL': 'IS NULL 値がない',
  'IS NOT NULL': 'IS NOT NULL 値がある',
};

interface Props {
  sources: readonly SqlSource[];
  conditions: Conditions;
  /** Whether conditions may be about aggregates, as in `HAVING`. */
  aggregates: boolean;
  /** Whether a condition may compare with the value of a subquery. */
  subquery?: boolean;
  onChange: (conditions: Conditions) => void;
}

export const ConditionsEditor: React.FC<Props> = ({ sources, conditions, aggregates, subquery, onChange }) => {
  const { connector, list } = conditions;
  return (
    <VStack align="stretch" spacing={2}>
      {list.map((condition, index) => (
        <HStack key={index} flexWrap="wrap" spacing={2}>
          {index === 1 && (
            <Select
              aria-label="条件のつなぎ方"
              bg="white"
              size="sm"
              value={connector}
              w="auto"
              onChange={({ target: { value } }) => onChange({ connector: value === 'OR' ? 'OR' : 'AND', list })}
            >
              <option value="AND">AND かつ</option>
              <option value="OR">OR または</option>
            </Select>
          )}
          {index > 1 && (
            <Text fontFamily="mono" fontSize="sm">
              {connector}
            </Text>
          )}
          <ConditionEditor
            aggregates={aggregates}
            condition={condition}
            sources={sources}
            subquery={subquery}
            onChange={(next) => onChange({ connector, list: list.with(index, next) })}
          />
          {list.length > 1 && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => onChange({ connector, list: list.filter((_, other) => other !== index) })}
            >
              外す
            </Button>
          )}
        </HStack>
      ))}
      <Button
        alignSelf="flex-start"
        size="sm"
        variant="outline"
        onClick={() => onChange({ connector, list: [...list, emptyCondition()] })}
      >
        ＋ 条件を追加
      </Button>
    </VStack>
  );
};

interface ConditionEditorProps extends Pick<Props, 'sources' | 'aggregates' | 'subquery'> {
  condition: Condition;
  onChange: (condition: Condition) => void;
}

const COMPARED = ['value', 'subquery'] as const;
const COMPARED_LABELS: Record<(typeof COMPARED)[number], string> = {
  value: '値と比べる',
  subquery: '副問い合わせの結果と比べる',
};

const ConditionEditor: React.FC<ConditionEditorProps> = ({ sources, aggregates, subquery, condition, onChange }) => {
  const { operand, operator, values } = condition;
  const comparesWithSubquery = condition.subquery && SINGLE_VALUE_OPERATORS.has(operator);
  const listsValues = LIST_OPERATORS.has(operator);
  const valueInput = (index: 0 | 1, label: string): React.ReactNode => (
    <Input
      aria-label={label}
      bg="white"
      placeholder={listsValues ? '値, 値, …' : '値'}
      size="sm"
      value={values[index]}
      w={listsValues ? 48 : 28}
      onChange={({ target: { value } }) =>
        onChange({ ...condition, values: index === 0 ? [value, values[1]] : [values[0], value] })
      }
    />
  );
  return (
    <>
      <ItemPicker
        aggregates={aggregates}
        item={operand}
        sources={sources}
        onChange={(item) => onChange({ ...condition, operand: item })}
      />
      <ChoiceSelect
        label="比較のしかた"
        labels={OPERATOR_LABELS}
        options={OPERATORS}
        value={operator}
        onChange={(next) => onChange({ ...condition, operator: next })}
      />
      {subquery && SINGLE_VALUE_OPERATORS.has(operator) && (
        <ChoiceSelect
          label="比べる相手"
          labels={COMPARED_LABELS}
          options={COMPARED}
          value={comparesWithSubquery ? 'subquery' : 'value'}
          onChange={(compared) => onChange({ ...condition, subquery: compared === 'subquery' ? true : undefined })}
        />
      )}
      {!operator.startsWith('IS') &&
        !comparesWithSubquery &&
        valueInput(0, operator === 'BETWEEN' ? '範囲の最小の値' : '比較する値')}
      {operator === 'BETWEEN' && (
        <>
          <Text fontSize="sm">から</Text>
          {valueInput(1, '範囲の最大の値')}
          <Text fontSize="sm">まで</Text>
        </>
      )}
    </>
  );
};
