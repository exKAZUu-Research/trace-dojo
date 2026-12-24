import { useState } from 'react';
import { useImmer } from 'use-immer';

import { SqlFailureAlert, SqlRunnerFailedAlert } from '@/components/molecules/SqlAttemptView';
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
  assembleCompound,
  assembledSources,
  assembleModification,
  assembleNamedQuery,
  assembleSql,
  assembleTransaction,
  type Assembly,
  emptyAssembly,
  type SqlLine,
  stepQuery,
  stepSources,
} from '@/problems/sql/steps/assembly';
import type { SqlSource, SqlStepClause } from '@/problems/sql/steps/columns';
import { isCompoundPlan, type SetOperator, setOperatorsOf } from '@/problems/sql/steps/compound';
import { DELETE_STATEMENTS, type DeleteStatement, modificationKindOf } from '@/problems/sql/steps/modification';
import type { NamedQueryKind } from '@/problems/sql/steps/namedQuery';
import type { SqlStep, SqlStepPlan } from '@/problems/sql/steps/plan';
import { gradeStep } from '@/problems/sql/steps/run';
import { TRANSACTION_ENDS, type TransactionEnd } from '@/problems/sql/steps/transaction';
import type { SqlSubmission } from '@/problems/sql/submission';
import type { SqlWritingProblem } from '@/problems/sql/types';
import { useSqlStepPreview } from '@/problems/sql/useSqlProblem';
import type { SqlDialectName } from '@/sql/dialects';
import type { SqlTableContents } from '@/sql/execute';

import { AssignmentsEditor } from './AssignmentsEditor';
import { ChoiceSelect } from './ChoiceSelect';
import { clauseTextsOf } from './clauseTexts';
import { ColumnToggles } from './ColumnToggles';
import { ConditionsEditor } from './ConditionsEditor';
import { ExistsEditor } from './ExistsEditor';
import { JoinsEditor } from './JoinsEditor';
import { QueryEditor } from './QueryEditor';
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

const SET_OPERATOR_LABELS: Record<SetOperator, string> = {
  UNION: 'UNION 合わせる（重複は 1 行に）',
  'UNION ALL': 'UNION ALL 合わせる（重複も残す）',
  INTERSECT: 'INTERSECT 両方にある行',
  EXCEPT: 'EXCEPT 1つ目にだけある行',
  MINUS: 'MINUS 1つ目にだけある行',
};

const DELETE_STATEMENT_LABELS: Record<DeleteStatement, string> = {
  DELETE: 'DELETE 表から取り除く',
  SELECT: 'SELECT 取り出して見る',
};

const TRANSACTION_END_LABELS: Record<TransactionEnd, string> = {
  COMMIT: 'COMMIT 変更を確定する',
  ROLLBACK: 'ROLLBACK 変更を取り消す',
};

interface Props {
  problem: SqlWritingProblem;
  plan: SqlStepPlan;
  initialTables: readonly SqlTableContents[];
  onSubmitted: (submission: SqlSubmission) => void;
}

/** Step mode of a problem that asks for SQL: learners put parts in each clause, which write the SQL. */
export const SqlStepWriting: React.FC<Props> = ({ problem, plan, initialTables, onSubmitted }) => {
  const progress = useStepProgress(plan, onSubmitted);
  const tablesOf = (part: SqlStep['part']): readonly SqlTableContents[] =>
    plan.steps.find((step) => step.part === part)?.query?.tables ?? initialTables;
  const startOf = (part: SqlStep['part']): Assembly => {
    const { sources } = plan.steps.find((step) => step.part === part)?.query ?? plan;
    // The table to start from is part of the answer when the SQL joins tables.
    return emptyAssembly(problem.dialect, sources.length === 1 ? sources[0].table : tablesOf(part)[0].name);
  };
  const [assembly, setAssembly] = useImmer((): Assembly => ({ ...startOf(undefined), aliases: plan.aliases }));
  const [namedAssembly, setNamedAssembly] = useImmer(() => startOf(plan.named?.kind));
  const [grading, setGrading] = useState<'running' | 'runnerFailed'>();

  const { current, currentIndex, viewedIndex, submit } = progress;
  const reached = plan.steps.slice(0, currentIndex + 1);
  const clausesOf = (part: SqlStep['part']): SqlStepClause[] =>
    reached.filter((step) => step.part === part).map(({ clause }) => clause);
  const lines = assembleLines(plan, { main: assembly, named: namedAssembly }, clausesOf, tablesOf);
  const step = current ?? plan.steps[viewedIndex];
  const partAssembly = step.part ? namedAssembly : assembly;
  const query = stepQuery(lines, step, partAssembly.base);
  const sources = stepSources(partAssembly, step.clause, tablesOf(step.part));

  const grade = async (step: SqlStep): Promise<void> => {
    if (grading === 'running' || query === undefined) return;
    setGrading('running');
    try {
      const { verdict, missing } = await gradeStep(executeSqlInBrowser, problem, query, step, sources);
      setGrading(undefined);
      submit(missing === undefined ? MISTAKES[verdict] : missingMessage(missing), { answer: query, verdict });
    } catch (error) {
      // Nothing was graded, so nothing is recorded.
      console.error(error);
      setGrading('runnerFailed');
    }
  };

  return (
    <StepFrame
      dialect={problem.dialect}
      instruction="writing"
      plan={plan}
      progress={progress}
      solvedMessage="正解です！SQL が完成しました。上の SQL が、あなたの組み立てた答えです。"
      sql={<AssembledSql dialect={problem.dialect} framed={plan.steps[viewedIndex]} lines={lines} reached={reached} />}
    >
      {current && (
        // Parts that change while they are graded would pass or fail unseen.
        <Box as="fieldset" display="contents" disabled={grading === 'running'}>
          <PartsEditor
            assembly={partAssembly}
            initialTables={tablesOf(current.part)}
            isGrouped={clausesOf(current.part).includes('groupBy')}
            named={
              plan.named && {
                kind: plan.named.kind,
                sources: assembledSources(namedAssembly, tablesOf(plan.named.kind)),
              }
            }
            step={current}
            windows={plan.selected.some(({ kind }) => kind === 'window')}
            onChange={(parts) =>
              (current.part ? setNamedAssembly : setAssembly)((draft) => Object.assign(draft, parts))
            }
          />
          <Heading as="h4" size="xs">
            この句の後の表
          </Heading>
          <Preview problem={problem} query={query} sources={sources} step={current} />
          <Button
            alignSelf="flex-start"
            colorScheme="brand"
            isDisabled={query === undefined}
            isLoading={grading === 'running'}
            onClick={() => void grade(current)}
          >
            提出
          </Button>
          {grading === 'runnerFailed' && <SqlRunnerFailedAlert />}
        </Box>
      )}
    </StepFrame>
  );
};

function missingMessage(missing: string): string {
  return `不正解です。この句の後の表は合っていますが、問題文の求める書き方（${missing}）になっていません。`;
}

/** The lines of the SQL that learners assemble, of whichever form the model answer has. */
function assembleLines(
  plan: SqlStepPlan,
  { main, named }: { main: Assembly; named: Assembly },
  clausesOf: (part: SqlStep['part']) => SqlStepClause[],
  tablesOf: (part: SqlStep['part']) => readonly SqlTableContents[]
): SqlLine[] {
  const modification = modificationKindOf(plan.steps);
  if (isCompoundPlan(plan.steps)) return assembleCompound(main, tablesOf(undefined));
  if (modification && plan.steps.some(({ clause }) => clause === 'endTransaction')) {
    return assembleTransaction(
      modification,
      main,
      clausesOf(undefined).includes('endTransaction'),
      tablesOf(undefined)
    );
  }
  if (modification) return assembleModification(modification, main, tablesOf(undefined));
  if (!plan.named) return assembleSql(main, clausesOf(undefined), tablesOf(undefined));
  const { kind } = plan.named;
  return assembleNamedQuery(
    plan.named,
    { main, inner: named },
    { main: clausesOf(undefined), inner: clausesOf(kind) },
    { main: tablesOf(undefined), inner: tablesOf(kind) }
  );
}

interface PartsEditorProps {
  step: SqlStep;
  assembly: Assembly;
  initialTables: readonly SqlTableContents[];
  isGrouped: boolean;
  /** How the SQL has a query that its SELECT reads, and the tables of that query as learners made it. */
  named?: { kind: NamedQueryKind; sources: readonly SqlSource[] };
  /** Whether the SELECT takes a window function. */
  windows: boolean;
  onChange: (parts: Partial<Assembly>) => void;
}

// code-gauge-allow functionNcss -- The dispatch to the editor of each clause, one case per clause.
const PartsEditor: React.FC<PartsEditorProps> = ({
  step: { clause, part },
  assembly,
  initialTables,
  isGrouped,
  named,
  windows,
  onChange,
}) => {
  const sources = assembledSources(assembly, initialTables);
  switch (clause) {
    case 'from': {
      return <JoinsEditor assembly={assembly} tables={initialTables} onChange={onChange} />;
    }
    case 'where':
    case 'targets': {
      return (
        <ConditionsEditor
          aggregates={false}
          conditions={assembly.where}
          sources={sources}
          subquery={named?.kind === 'scalar' && !part}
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
    case 'partitionBy': {
      return (
        <ColumnToggles
          selected={assembly.partitionBy}
          sources={sources}
          onChange={(partitionBy) => onChange({ partitionBy })}
        />
      );
    }
    case 'windowOrder': {
      return (
        <SortKeysEditor
          aggregates={false}
          sortKeys={assembly.windowOrder}
          sources={sources}
          onChange={(windowOrder) => onChange({ windowOrder })}
        />
      );
    }
    case 'select': {
      return (
        <SelectItemsPicker
          items={assembly.select}
          sources={sources}
          windows={windows}
          onChange={(select) => onChange({ select })}
        />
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
      return <LimitEditor assembly={assembly} onChange={onChange} />;
    }
    case 'set': {
      return <AssignmentsEditor assignments={assembly.set} sources={sources} onChange={(set) => onChange({ set })} />;
    }
    case 'firstSelect': {
      return <QueryEditor query={assembly} tables={initialTables} onChange={onChange} />;
    }
    case 'secondSelect': {
      return <QueryEditor query={assembly.second} tables={initialTables} onChange={(second) => onChange({ second })} />;
    }
    case 'exists': {
      return (
        <ExistsEditor
          inner={named?.sources ?? []}
          outer={sources}
          tie={assembly.exists}
          onChange={(exists) => onChange({ exists })}
        />
      );
    }
    case 'setOperation':
    case 'endTransaction':
    case 'delete': {
      return <ChoicePart assembly={assembly} clause={clause} onChange={onChange} />;
    }
    case 'distinct': {
      // `planSteps` gives no steps to writing problems with DISTINCT.
      return;
    }
  }
};

interface ChoicePartProps {
  clause: 'setOperation' | 'endTransaction' | 'delete';
  assembly: Assembly;
  onChange: (parts: Partial<Assembly>) => void;
}

/** The one part of a step that picks how SQL combines results, ends a transaction, or treats the rows a DELETE picks. */
const ChoicePart: React.FC<ChoicePartProps> = ({ clause, assembly, onChange }) => {
  switch (clause) {
    case 'setOperation': {
      return (
        <ChoiceSelect
          label="組み合わせ方"
          labels={SET_OPERATOR_LABELS}
          options={setOperatorsOf(assembly.dialect)}
          placeholder="組み合わせ方を選ぶ"
          value={assembly.setOperator}
          onChange={(setOperator) => onChange({ setOperator })}
        />
      );
    }
    case 'endTransaction': {
      return (
        <ChoiceSelect
          label="変更の扱い"
          labels={TRANSACTION_END_LABELS}
          options={TRANSACTION_ENDS}
          placeholder="確定か取り消しかを選ぶ"
          value={assembly.transactionEnd}
          onChange={(transactionEnd) => onChange({ transactionEnd })}
        />
      );
    }
    case 'delete': {
      return (
        <ChoiceSelect
          label="選んだ行の扱い"
          labels={DELETE_STATEMENT_LABELS}
          options={DELETE_STATEMENTS}
          placeholder="文を選ぶ"
          value={assembly.deleteStatement}
          onChange={(deleteStatement) => onChange({ deleteStatement })}
        />
      );
    }
  }
};

const LimitEditor: React.FC<Pick<PartsEditorProps, 'assembly' | 'onChange'>> = ({ assembly, onChange }) => (
  <HStack spacing={4}>
    <CountInput label="取り出す行の数" value={assembly.limit} onChange={(limit) => onChange({ limit })} />
    <CountInput
      label="読み飛ばす行の数（なければ空欄）"
      value={assembly.offset}
      onChange={(offset) => onChange({ offset })}
    />
  </HStack>
);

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
  const { data, error } = useSqlStepPreview(problem, query, step, sources);
  if (error) {
    console.error(error);
    return <SqlRunnerFailedAlert />;
  }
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
  dialect: SqlDialectName;
  lines: readonly SqlLine[];
  /** The steps that learners reached; the first line of a statement is not theirs before its step. */
  reached: readonly SqlStep[];
  framed: SqlStep;
}

const HEADS: ReadonlySet<SqlStepClause> = new Set(['select', 'set', 'delete', 'secondSelect', 'setOperation']);

const AssembledSql: React.FC<AssembledSqlProps> = ({ dialect, lines, reached, framed }) => (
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
    {lines.map(({ clause, part, sql, placeholder }, index) => (
      <Box
        // oxlint-disable-next-line react/no-array-index-key -- Lines have no identity of their own, and their order is fixed.
        key={index}
        borderColor={clause === framed.clause && part === framed.part ? 'red.500' : 'transparent'}
        borderRadius="sm"
        borderWidth={2}
        color={
          clause && HEADS.has(clause) && !reached.some((step) => step.clause === clause && step.part === part)
            ? 'gray.400'
            : undefined
        }
        ml={part || clause === 'partitionBy' || clause === 'windowOrder' ? 4 : undefined}
        px={1}
        w="fit-content"
      >
        {sql ?? placeholder ?? (clause && `${clauseTextsOf({ clause }, dialect).label} …`)}
        {index === lines.length - 1 && ';'}
      </Box>
    ))}
  </Box>
);
