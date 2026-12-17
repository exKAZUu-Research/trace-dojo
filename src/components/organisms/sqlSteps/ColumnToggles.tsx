import { useId } from 'react';
import { MdCheck } from 'react-icons/md';

import { Box, HStack, Icon, Text } from '@/infrastructures/useClient/chakra';
import { type ColumnId, columnIdsOf, columnSql, type SqlSource } from '@/problems/sql/steps/columns';

import { PartButton } from './PartButton';

interface Props {
  sources: readonly SqlSource[];
  selected: readonly ColumnId[];
  onChange: (selected: ColumnId[]) => void;
}

/** The columns to group rows by, in the order that learners press them. */
export const ColumnToggles: React.FC<Props> = ({ sources, selected, onChange }) => {
  const labelId = useId();
  return (
    <Box
      aria-labelledby={labelId}
      as="fieldset"
      bg="blue.50"
      borderColor="blue.200"
      borderRadius="md"
      borderWidth={2}
      px={3}
      py={2}
    >
      <Text fontSize="sm" fontWeight="bold" id={labelId} mb={2}>
        グループにまとめる列（複数のこともあります）
      </Text>
      <HStack flexWrap="wrap" spacing={2}>
        {columnIdsOf(sources).map((column) => {
          const isSelected = selected.includes(column);
          return (
            <PartButton
              key={column}
              aria-pressed={isSelected}
              fontFamily="mono"
              isSelected={isSelected}
              leftIcon={isSelected ? <Icon as={MdCheck} /> : undefined}
              onClick={() =>
                onChange(isSelected ? selected.filter((other) => other !== column) : [...selected, column])
              }
            >
              {columnSql(column, sources)}
            </PartButton>
          );
        })}
      </HStack>
    </Box>
  );
};
