import { MdCheck } from 'react-icons/md';

import { SqlTable } from '@/components/molecules/SqlTable';
import { Alert, AlertIcon, Button, Heading, HStack, Icon, Text, VStack } from '@/infrastructures/useClient/chakra';
import type { StepTable } from '@/problems/sql/steps/columns';
import type { SqlStepPlan } from '@/problems/sql/steps/plan';

import { clauseTextsOf } from './clauseTexts';
import type { StepProgress } from './useStepProgress';

interface Props {
  plan: SqlStepPlan;
  progress: StepProgress;
  instruction: 'choosing' | 'writing';
  /** Shown once every step is finished. */
  solvedMessage: string;
  /** The SQL, with the clause of the viewed step framed. */
  sql: React.ReactNode;
  /** What learners work with in the current step. */
  children: React.ReactNode;
}

/** The steps of a problem, the SQL, and the viewed step: the work of the current one, or the table of a finished one. */
export const StepFrame: React.FC<Props> = ({ plan, progress, instruction, solvedMessage, sql, children }) => {
  const { current, currentIndex, viewedIndex, mistake, view } = progress;
  const viewed = plan.steps[viewedIndex];
  const texts = clauseTextsOf(viewed);
  const isWorking = viewedIndex === currentIndex;
  return (
    <VStack align="stretch" spacing={5}>
      <StepNavigation plan={plan} progress={progress} />
      {sql}
      {currentIndex > 0 && isWorking && !mistake && (
        <Alert status="success">
          <AlertIcon />
          正解です。次のステップに進みましょう。
        </Alert>
      )}
      {!current && (
        <Alert status="success">
          <AlertIcon />
          {solvedMessage}
        </Alert>
      )}
      <VStack align="stretch" spacing={4}>
        <Heading as="h3" size="sm">
          ステップ {viewedIndex + 1}：{texts.label}
        </Heading>
        {isWorking ? (
          <>
            <VStack align="stretch" spacing={1}>
              <Text fontSize="lg" fontWeight="bold">
                {texts[instruction]}
              </Text>
              <Text color="gray.600" fontSize="sm">
                {texts.description}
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
            <Text>{texts.description}この句の後の表は、次のとおりです。</Text>
            <StepTableView table={viewed.after} />
            {current && (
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

const StepNavigation: React.FC<Pick<Props, 'plan' | 'progress'>> = ({ plan, progress }) => (
  <HStack as="nav" aria-label="ステップ" flexWrap="wrap" spacing={2}>
    {plan.steps.map((step, index) => (
      <HStack key={step.clause} spacing={2}>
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
          {index + 1}. {clauseTextsOf(step).label}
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
