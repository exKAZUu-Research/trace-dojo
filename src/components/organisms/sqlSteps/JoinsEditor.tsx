import { Button, HStack, Select, Text, VStack } from '@/infrastructures/useClient/chakra';
import { assembledSources, type Assembly, type Join } from '@/problems/sql/steps/assembly';
import { sourceOf } from '@/problems/sql/steps/columns';
import type { SqlTableContents } from '@/sql/execute';

import { ItemPicker } from './ItemPicker';
import { PartButton } from './PartButton';

interface Props {
  tables: readonly SqlTableContents[];
  assembly: Assembly;
  onChange: (from: Pick<Assembly, 'base' | 'joins'>) => void;
}

/** The tables that `FROM` reads, each joined to those before it by an equal pair of columns. */
export const JoinsEditor: React.FC<Props> = ({ tables, assembly, onChange }) => {
  const { base, joins } = assembly;
  const sources = assembledSources(assembly, tables);
  const unused = tables.filter(({ name }) => !sources.some(({ table }) => table === name));
  const setJoin = (index: number, join: Join): void => onChange({ base, joins: joins.with(index, join) });
  return (
    <VStack align="stretch" spacing={2}>
      <HStack spacing={2}>
        <Text fontFamily="mono" fontSize="sm">
          FROM
        </Text>
        <Select
          aria-label="元になる表"
          bg="white"
          fontFamily="mono"
          size="sm"
          value={base}
          w="auto"
          // The joins name columns of the tables before them, so they start over with another base.
          onChange={({ target: { value } }) => onChange({ base: value, joins: [] })}
        >
          {tables.map(({ name }) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
      </HStack>
      {joins.map((join, index) => {
        const table = tables.find(({ name }) => name === join.table);
        const choices = [...(table ? [table] : []), ...unused];
        return (
          <HStack key={index} flexWrap="wrap" spacing={2}>
            <Select
              aria-label="つなぎ方"
              bg="white"
              size="sm"
              value={join.kind}
              w="auto"
              onChange={({ target: { value } }) =>
                setJoin(index, { ...join, kind: value === 'LEFT JOIN' ? 'LEFT JOIN' : 'JOIN' })
              }
            >
              <option value="JOIN">JOIN 合う行だけ</option>
              <option value="LEFT JOIN">LEFT JOIN 左の表は全部残す</option>
            </Select>
            <Select
              aria-label="つなぐ表"
              bg="white"
              fontFamily="mono"
              size="sm"
              value={join.table}
              w="auto"
              onChange={({ target: { value } }) =>
                onChange({
                  base,
                  joins: [...joins.slice(0, index), { kind: join.kind, table: value, left: join.left }],
                })
              }
            >
              {choices.map(({ name }) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </Select>
            <Text fontFamily="mono" fontSize="sm">
              ON
            </Text>
            <ItemPicker
              aggregates={false}
              item={join.left && { kind: 'column', column: join.left }}
              sources={sources.slice(0, index + 1)}
              onChange={({ column }) => setJoin(index, { ...join, left: column })}
            />
            <Text fontFamily="mono" fontSize="sm">
              =
            </Text>
            <ItemPicker
              aggregates={false}
              item={join.right && { kind: 'column', column: join.right }}
              sources={table ? [sourceOf(table)] : []}
              onChange={({ column }) => setJoin(index, { ...join, right: column })}
            />
            <Button size="xs" variant="ghost" onClick={() => onChange({ base, joins: joins.slice(0, index) })}>
              外す
            </Button>
          </HStack>
        );
      })}
      {unused.length > 0 && (
        <PartButton
          alignSelf="flex-start"
          onClick={() => onChange({ base, joins: [...joins, { kind: 'JOIN', table: unused[0].name }] })}
        >
          ＋ 表をつなぐ
        </PartButton>
      )}
    </VStack>
  );
};
