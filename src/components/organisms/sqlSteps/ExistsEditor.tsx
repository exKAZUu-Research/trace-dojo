import { HStack, Text } from '@/infrastructures/useClient/chakra';
import type { Assembly } from '@/problems/sql/steps/assembly';
import type { SqlSource } from '@/problems/sql/steps/columns';

import { ItemPicker } from './ItemPicker';

interface Props {
  tie: Assembly['exists'];
  /** The tables of the query of `EXISTS`. */
  inner: readonly SqlSource[];
  /** The tables of the SELECT whose rows `EXISTS` tests. */
  outer: readonly SqlSource[];
  onChange: (tie: Assembly['exists']) => void;
}

/** Picks the columns that tie a row of the query of `EXISTS` to the row that it tests. */
export const ExistsEditor: React.FC<Props> = ({ tie, inner, outer, onChange }) => (
  <HStack flexWrap="wrap" spacing={2}>
    <Text fontSize="sm">副問い合わせの</Text>
    <ItemPicker
      aggregates={false}
      item={tie.inner && { kind: 'column', column: tie.inner }}
      sources={inner}
      onChange={({ column }) => onChange({ ...tie, inner: column })}
    />
    <Text fontFamily="mono" fontSize="sm">
      =
    </Text>
    <ItemPicker
      aggregates={false}
      item={tie.outer && { kind: 'column', column: tie.outer }}
      sources={outer}
      onChange={({ column }) => onChange({ ...tie, outer: column })}
    />
  </HStack>
);
