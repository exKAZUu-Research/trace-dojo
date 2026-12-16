import { MdCheck } from 'react-icons/md';

import { SqlTable } from '@/components/molecules/SqlTable';
import { Alert, AlertIcon, Button, Heading, HStack, Icon, Text, VStack } from '@/infrastructures/useClient/chakra';
import type { StepTable } from '@/problems/sql/steps/columns';
import type { SqlStepPlan } from '@/problems/sql/steps/plan';
import type { SqlProblem } from '@/problems/sql/types';

import { CHOICE_TEXTS, clauseTextsOf, stepLabelsOf } from './clauseTexts';
import type { StepProgress } from './useStepProgress';

interface Props {
  plan: SqlStepPlan;
  progress: StepProgress;
  kind: SqlProblem['kind'];
  /** Shown once every step is finished, unless the last step itself says so. */
  solvedMessage?: string;
  /** The SQL, with the clause of the viewed step framed. */
  sql: React.ReactNode;
  /** What learners work with in the current step. */
  children: React.ReactNode;
}

/**
 * The steps of a problem, the SQL, and the viewed step: the work of the current one, or the table of a finished one. The
 * choice of the table stays as learners answered it.
 */
export const StepFrame: React.FC<Props> = ({ plan, progress, kind, solvedMessage, sql, children }) => {
  const { currentIndex, viewedIndex, mistake, view } = progress;
  const labels = stepLabelsOf(plan, kind);
  const viewed = plan.steps.at(viewedIndex);
  const isSolved = currentIndex === labels.length;
  const isWorking = viewedIndex === currentIndex;
  return (
    <VStack align="stretch" spacing={5}>
      <StepNavigation labels={labels} progress={progress} />
      {sql}
      {currentIndex > 0 && isWorking && !mistake && (
        <Alert status="success">
          <AlertIcon />
          正解です。次のステップに進みましょう。
        </Alert>
      )}
      {isSolved && solvedMessage && (
        <Alert status="success">
          <AlertIcon />
          {solvedMessage}
        </Alert>
      )}
      <VStack align="stretch" spacing={4}>
        <Heading as="h3" size="sm">
          ステップ {viewedIndex + 1}：{labels[viewedIndex]}
        </Heading>
        {isWorking || !viewed ? (
          <>
            <VStack align="stretch" spacing={1}>
              <Text fontSize="lg" fontWeight="bold">
                {viewed ? clauseTextsOf(viewed)[kind === 'writeSql' ? 'writing' : 'choosing'] : CHOICE_TEXTS.choosing}
              </Text>
              <Text color="gray.600" fontSize="sm">
                {(viewed ? clauseTextsOf(viewed) : CHOICE_TEXTS).description}
              </Text>
            </VStack>
            {children}
            {mistake && (
              <Alert status="error">
                <AlertIcon />
                {mistake}
              </Alert>
            )}
          </>
        ) : (
          <>
            <Text>{clauseTextsOf(viewed).description}この句の後の表は、次のとおりです。</Text>
            <StepTableView table={viewed.after} />
            {!isSolved && (
              <Button alignSelf="flex-start" size="sm" onClick={() => view(currentIndex)}>
                今のステップに戻る
              </Button>
            )}
          </>
        )}
      </VStack>
    </VStack>
  );
};

const StepNavigation: React.FC<{ labels: readonly string[]; progress: StepProgress }> = ({ labels, progress }) => (
  <HStack as="nav" aria-label="ステップ" flexWrap="wrap" spacing={2}>
    {labels.map((label, index) => (
      <HStack key={label} spacing={2}>
        {index > 0 && <Text color="gray.400">→</Text>}
        <Button
          aria-current={index === progress.viewedIndex ? 'step' : undefined}
          borderColor={index === progress.viewedIndex ? 'red.500' : undefined}
          borderWidth={index === progress.viewedIndex ? 2 : 1}
          colorScheme={index < progress.currentIndex ? 'green' : undefined}
          fontFamily="mono"
          isDisabled={index > progress.currentIndex}
          leftIcon={index < progress.currentIndex ? <Icon as={MdCheck} /> : undefined}
          size="sm"
          variant="outline"
          onClick={() => progress.view(index)}
        >
          {index + 1}. {label}
        </Button>
      </HStack>
    ))}
  </HStack>
);

export const StepTableView: React.FC<{ table: StepTable }> = ({ table: { columns, rows } }) => (
  <SqlTable columns={shortColumnNames(columns)} marks={rows} rows={rows.map(({ cells }) => cells)} />
);

/** Column names without their table's name, unless the columns come from several tables. */
export function shortColumnNames(columns: readonly string[]): string[] {
  const tables = new Set(columns.map((column) => column.split('.')[0]));
  return columns.map((column) => (tables.size === 1 ? column.split('.').slice(1).join('.') || column : column));
}
