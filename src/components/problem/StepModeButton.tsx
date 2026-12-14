'use client';

import { Button, Tooltip } from '@/infrastructures/useClient/chakra';
import type { ProblemType } from '@/types';

interface Props {
  problemType: ProblemType;
  /** What a learner should know before giving up answering the problem as a whole. */
  tooltip: string;
  onClick: () => void;
}

export const StepModeButton: React.FC<Props> = ({ problemType, tooltip, onClick }) => {
  const isExecutionResult = problemType === 'executionResult';
  return (
    <Tooltip label={isExecutionResult ? tooltip : undefined}>
      <Button colorScheme="blue" variant="outline" onClick={onClick}>
        {isExecutionResult ? '諦めてステップ実行モードに移る' : 'ステップ実行モードで最初からやり直す'}
      </Button>
    </Tooltip>
  );
};
