import { Button, HStack, Select, VStack } from '@/infrastructures/useClient/chakra';
import type { SortKey } from '@/problems/sql/steps/assembly';
import type { SqlSource } from '@/problems/sql/steps/columns';

import { ItemPicker } from './ItemPicker';

interface Props {
  sources: readonly SqlSource[];
  sortKeys: readonly SortKey[];
  /** Whether rows are grouped, so that they can be ordered by an aggregate. */
  aggregates: boolean;
  onChange: (sortKeys: SortKey[]) => void;
}

export const SortKeysEditor: React.FC<Props> = ({ sources, sortKeys, aggregates, onChange }) => (
  <VStack align="stretch" spacing={2}>
    {sortKeys.map((sortKey, index) => (
      <HStack key={index} flexWrap="wrap" spacing={2}>
        <ItemPicker
          aggregates={aggregates}
          item={sortKey.item}
          sources={sources}
          onChange={(item) => onChange(sortKeys.with(index, { ...sortKey, item }))}
        />
        <Select
          aria-label="順番"
          bg="white"
          size="sm"
          value={sortKey.descending ? 'DESC' : 'ASC'}
          w="auto"
          onChange={({ target: { value } }) =>
            onChange(sortKeys.with(index, { ...sortKey, descending: value === 'DESC' }))
          }
        >
          <option value="ASC">小さい順（ASC）</option>
          <option value="DESC">大きい順（DESC）</option>
        </Select>
        {sortKeys.length > 1 && (
          <Button size="xs" variant="ghost" onClick={() => onChange(sortKeys.filter((_, other) => other !== index))}>
            外す
          </Button>
        )}
      </HStack>
    ))}
    <Button
      alignSelf="flex-start"
      size="sm"
      variant="outline"
      onClick={() => onChange([...sortKeys, { descending: false }])}
    >
      ＋ 次の基準を追加
    </Button>
  </VStack>
);
