import { useState } from 'react';

import { Box, Button, HStack, Tag, TagCloseButton, TagLabel, Text, VStack } from '@/infrastructures/useClient/chakra';
import { columnIdsOf, columnSql, type SqlSource } from '@/problems/sql/steps/columns';
import { itemLabel, type SelectItem } from '@/problems/sql/steps/selectItems';

import { ItemPicker } from './ItemPicker';

interface Props {
  sources: readonly SqlSource[];
  items: readonly SelectItem[];
  onChange: (items: SelectItem[]) => void;
}

/** The columns of the result: pressing a part adds it to the end of the area of taken columns. */
export const SelectItemsPicker: React.FC<Props> = ({ sources, items, onChange }) => {
  const [aggregate, setAggregate] = useState<SelectItem>({
    kind: 'aggregate',
    aggregate: 'COUNT',
    column: undefined,
  });
  return (
    <VStack align="stretch" spacing={3}>
      <HStack flexWrap="wrap" spacing={2}>
        <Text fontSize="sm">列の部品：</Text>
        {columnIdsOf(sources).map((column) => (
          <Button
            key={column}
            fontFamily="mono"
            size="sm"
            variant="outline"
            onClick={() => onChange([...items, { kind: 'column', column }])}
          >
            {columnSql(column, sources)}
          </Button>
        ))}
      </HStack>
      <HStack flexWrap="wrap" spacing={2}>
        <Text fontSize="sm">集計の部品：</Text>
        <ItemPicker aggregates item={aggregate} sources={sources} onChange={setAggregate} />
        <Button
          isDisabled={aggregate.kind !== 'aggregate'}
          size="sm"
          variant="outline"
          onClick={() => onChange([...items, aggregate])}
        >
          追加
        </Button>
      </HStack>
      <Box bg="blue.50" borderColor="blue.200" borderRadius="md" borderStyle="dashed" borderWidth={2} px={3} py={2}>
        <Text color="gray.600" fontSize="sm" mb={1}>
          取り出す列（左から順）
        </Text>
        <HStack flexWrap="wrap" minH={8} spacing={2}>
          {items.map((item, index) => (
            <Tag key={index} colorScheme="brand" fontFamily="mono" variant="solid">
              <TagLabel>{itemLabel(item, sources)}</TagLabel>
              <TagCloseButton
                aria-label={`${itemLabel(item, sources)} を外す`}
                onClick={() => onChange(items.filter((_, other) => other !== index))}
              />
            </Tag>
          ))}
          {items.length === 0 && (
            <Text color="gray.500" fontSize="sm">
              部品を押すと、ここに入ります。
            </Text>
          )}
        </HStack>
      </Box>
    </VStack>
  );
};
