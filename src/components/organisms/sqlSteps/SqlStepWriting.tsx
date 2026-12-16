import { useState } from 'react';
import { useImmer } from 'use-immer';

import { SqlFailureAlert } from '@/components/molecules/SqlAttemptView';
import {
  Box,
  Button,
  Center,
  FormControl,
  FormLabel,
  Heading,
  HStack,
  Input,
  Spinner,
  Text,
} from '@/infrastructures/useClient/chakra';
import { executeSqlInBrowser } from '@/problems/sql/executeSqlInBrowser';
import type { SqlGrade } from '@/problems/sql/run';
import {
  assembledSources,
  assembleSql,
  type Assembly,
  emptyAssembly,
  type SqlLine,
} from '@/problems/sql/steps/assembly';
import type { SqlStep, SqlStepPlan } from '@/problems/sql/steps/plan';
import { gradeStep } from '@/problems/sql/steps/run';
import type { SqlWritingProblem } from '@/problems/sql/types';
import { useSqlStepPreview } from '@/problems/sql/useSqlProblem';
import type { SqlClause, SqlTableContents } from '@/sql/execute';

import { clauseTextsOf } from './clauseTexts';
import { ColumnToggles } from './ColumnToggles';
import { ConditionsEditor } from './ConditionsEditor';
import { JoinsEditor } from './JoinsEditor';
import { SelectItemsPicker } from './SelectItemsPicker';
import { SortKeysEditor } from './SortKeysEditor';
import { StepFrame, StepTableView } from './StepFrame';
import { useStepProgress } from './useStepProgress';

const MISTAKES: Record<SqlGrade['verdict'], string | undefined> = {
  correct: undefined,
  incorrect: '不正解です。この句の後の表が、問題文の求めるものと違います。部品の組み合わせを見直しましょう。',
  incorrectOnHidden:
    '不正解です。この表では合っていますが、数値を変えたほかの表では違う結果になりました。見えている値だけに合わせた条件になっていないか、確かめましょう。',
};

interface Props {
  problem: SqlWritingProblem;
  plan: SqlStepPlan;
  initialTables: readonly SqlTableContents[];
  onSolved?: () => void;
}

/** Step mode of a problem that asks for SQL: learners put parts in each clause, which write the SQL. */
export const SqlStepWriting: React.FC<Props> = ({ problem, plan, initialTables, onSolved }) => {
  const progress = useStepProgress(plan.steps.length, onSolved);
  const readsOneTable = plan.sources.length === 1;
  const [assembly, setAssembly] = useImmer(() =>
    // The table to start from is part of the answer when the SQL joins tables.
    emptyAssembly(readsOneTable ? plan.sources[0].table : initialTables[0].name)
  );
  const [grading, setGrading] = useState(false);

  const { currentIndex, viewedIndex, submit } = progress;
  const current = plan.steps.at(currentIndex);
  const clauses = plan.steps.slice(0, currentIndex + 1).map(({ clause }) => clause);
  const lines = assembleSql(assembly, clauses, initialTables);
  const query = lines.some(({ sql }) => sql === undefined) ? undefined : `${lines.map(({ sql }) => sql).join('\n')};`;
  const sources = assembledSources(assembly, initialTables);

  const grade = async (step: SqlStep): Promise<void> => {
    if (grading || query === undefined) return;
    setGrading(true);
    try {
      submit(MISTAKES[await gradeStep(executeSqlInBrowser, problem, query, step, sources)]);
    } finally {
      setGrading(false);
    }
  };

  return (
    <StepFrame
      kind={problem.kind}
      plan={plan}
      progress={progress}
      solvedMessage="正解です！SQL が完成しました。上の SQL が、あなたの組み立てた答えです。"
      sql={<AssembledSql clauses={clauses} framed={plan.steps[viewedIndex].clause} lines={lines} />}
    >
      {current && (
        // Parts that change while they are graded would pass or fail unseen.
        <Box as="fieldset" display="contents" disabled={grading}>
          <PartsEditor
            assembly={assembly}
            initialTables={initialTables}
            isGrouped={clauses.includes('groupBy')}
            step={current}
            onChange={(parts) => setAssembly((draft) => Object.assign(draft, parts))}
          />
          <Heading as="h4" size="xs">
            この句の後の表
          </Heading>
          <Preview problem={problem} query={query} sources={sources} step={current} />
          <Button
            alignSelf="flex-start"
            colorScheme="brand"
            isDisabled={query === undefined}
            isLoading={grading}
            onClick={() => void grade(current)}
          >
            提出
          </Button>
        </Box>
      )}
    </StepFrame>
  );
};

interface PartsEditorProps {
  step: SqlStep;
  assembly: Assembly;
  initialTables: readonly SqlTableContents[];
  isGrouped: boolean;
  onChange: (parts: Partial<Assembly>) => void;
}

const PartsEditor: React.FC<PartsEditorProps> = ({
  step: { clause },
  assembly,
  initialTables,
  isGrouped,
  onChange,
}) => {
  const sources = assembledSources(assembly, initialTables);
  switch (clause) {
    case 'from': {
      return <JoinsEditor assembly={assembly} tables={initialTables} onChange={onChange} />;
    }
    case 'where': {
      return (
        <ConditionsEditor
          aggregates={false}
          conditions={assembly.where}
          sources={sources}
          onChange={(where) => onChange({ where })}
        />
      );
    }
    case 'having': {
      return (
        <ConditionsEditor
          aggregates
          conditions={assembly.having}
          sources={sources}
          onChange={(having) => onChange({ having })}
        />
      );
    }
    case 'groupBy': {
      return (
        <ColumnToggles selected={assembly.groupBy} sources={sources} onChange={(groupBy) => onChange({ groupBy })} />
      );
    }
    case 'select': {
      return (
        <SelectItemsPicker items={assembly.select} sources={sources} onChange={(select) => onChange({ select })} />
      );
    }
    case 'orderBy': {
      return (
        <SortKeysEditor
          aggregates={isGrouped}
          sortKeys={assembly.orderBy}
          sources={sources}
          onChange={(orderBy) => onChange({ orderBy })}
        />
      );
    }
    case 'limit': {
      return (
        <HStack spacing={4}>
          <CountInput label="取り出す行の数" value={assembly.limit} onChange={(limit) => onChange({ limit })} />
          <CountInput
            label="読み飛ばす行の数（なければ空欄）"
            value={assembly.offset}
            onChange={(offset) => onChange({ offset })}
          />
        </HStack>
      );
    }
    case 'distinct': {
      // `planSteps` gives no steps to writing problems with DISTINCT.
      return;
    }
  }
};

const CountInput: React.FC<{ label: string; value: string; onChange: (value: string) => void }> = ({
  label,
  value,
  onChange,
}) => (
  <FormControl w="auto">
    <FormLabel fontSize="sm">{label}</FormLabel>
    <Input
      bg="white"
      inputMode="numeric"
      size="sm"
      value={value}
      w={24}
      onChange={(event) => onChange(event.target.value.normalize('NFKC').trim())}
    />
  </FormControl>
);

interface PreviewProps {
  problem: SqlWritingProblem;
  step: SqlStep;
  query: string | undefined;
  sources: Parameters<typeof useSqlStepPreview>[3];
}

const Preview: React.FC<PreviewProps> = ({ problem, step, query, sources }) => {
  const { data, error } = useSqlStepPreview(problem, query, step.clause, sources);
  if (error) throw error;
  if (query === undefined) {
    return <Text color="gray.600">部品をそろえると、ここに表が表示されます。</Text>;
  }
  if (!data) {
    return (
      <Center py={4}>
        <Spinner />
      </Center>
    );
  }
  return data.kind === 'executed' ? <StepTableView table={data.table} /> : <SqlFailureAlert failure={data} />;
};

interface AssembledSqlProps {
  lines: readonly SqlLine[];
  /** The clauses that learners reached; the SELECT clause is not theirs before its step. */
  clauses: readonly SqlClause[];
  framed: SqlClause;
}

const AssembledSql: React.FC<AssembledSqlProps> = ({ lines, clauses, framed }) => (
  <Box
    bg="gray.50"
    borderColor="gray.200"
    borderRadius="md"
    borderWidth={1}
    fontFamily="mono"
    fontSize="sm"
    lineHeight="tall"
    overflowX="auto"
    px={4}
    py={3}
    whiteSpace="pre-wrap"
  >
    {lines.map(({ clause, sql }, index) => (
      <Box
        key={clause}
        borderColor={clause === framed ? 'red.500' : 'transparent'}
        borderRadius="sm"
        borderWidth={2}
        color={clause === 'select' && !clauses.includes('select') ? 'gray.400' : undefined}
        px={1}
        w="fit-content"
      >
        {sql ?? `${clauseTextsOf({ clause }).label} …`}
        {index === lines.length - 1 && ';'}
      </Box>
    ))}
  </Box>
);
