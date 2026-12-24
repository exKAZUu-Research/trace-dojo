import { Badge, HStack } from '@/infrastructures/useClient/chakra';
import { sqlDialectLabels, sqlProblemKindLabels } from '@/problems/sql/labels';
import type { SqlProblem } from '@/problems/sql/types';

export const SqlProblemBadges: React.FC<{ problem: Pick<SqlProblem, 'kind' | 'dialect'> }> = ({ problem }) => (
  <HStack spacing={2}>
    <Badge colorScheme={problem.kind === 'writeSql' ? 'blue' : 'purple'} textTransform="none">
      {sqlProblemKindLabels[problem.kind]}
    </Badge>
    <Badge textTransform="none">{sqlDialectLabels[problem.dialect]}</Badge>
  </HStack>
);
