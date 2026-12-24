import type React from 'react';
import { useImmer } from 'use-immer';

import { Box, Table, TableContainer, Tbody, Td, Th, Thead, Tr } from '@/infrastructures/useClient/chakra';
import type { BrowserReadyLanguage } from '@/interpreter/browserReadyInterpreters';
import { formatTraceValue } from '@/problems/formatTraceValue';
import type { DisplayNode, TraceItemVariable } from '@/problems/trace';

interface VariablesProps {
  programmingLanguageId: BrowserReadyLanguage;
  traceItemVars: TraceItemVariable;
  referenceVars?: Record<string, DisplayNode>;
}

type DisplayRow =
  | { kind: 'scalar'; id: string; label: string; depth: number; text: string }
  | {
      kind: 'reference';
      id: string;
      label: string;
      depth: number;
      node: Extract<DisplayNode, { kind: 'object' | 'array' }>;
      expanded: boolean;
    };

export const Variables: React.FC<VariablesProps> = ({ programmingLanguageId, traceItemVars, referenceVars = {} }) => {
  const [expandedPaths, updateExpandedPaths] = useImmer<Record<string, boolean>>({});
  const rows = buildDisplayRows(traceItemVars, referenceVars, expandedPaths, programmingLanguageId);

  if (rows.length === 0) return <></>;

  return (
    <TableContainer textAlign="left">
      <Table>
        <Thead>
          <Tr>
            <Th pl="32px">変数/式</Th>
            <Th isNumeric w="0">
              値
            </Th>
          </Tr>
        </Thead>
        <Tbody>
          {rows.map((row) =>
            row.kind === 'reference' ? (
              <Tr key={row.id}>
                <Td colSpan={2} p={0}>
                  <Box
                    _focusVisible={{ outline: '2px solid', outlineColor: 'blue.500', outlineOffset: '2px' }}
                    _hover={{ bg: 'gray.100' }}
                    alignItems="baseline"
                    aria-expanded={row.expanded}
                    as="button"
                    bg="transparent"
                    border="0"
                    borderRadius="sm"
                    color="inherit"
                    cursor="pointer"
                    display="flex"
                    fontFamily="mono"
                    fontSize="inherit"
                    lineHeight="inherit"
                    pl={`${16 + row.depth * 16}px`}
                    pr="16px"
                    py="8px"
                    textAlign="left"
                    type="button"
                    w="100%"
                    onClick={() => {
                      updateExpandedPaths((draft) => {
                        draft[row.id] = !row.expanded;
                      });
                    }}
                  >
                    <Box aria-hidden="true" as="span" flexShrink={0} w="16px">
                      {row.expanded ? '▾' : '▸'}
                    </Box>
                    <Box as="span" flexShrink={0}>
                      {row.label}
                    </Box>
                    <Box as="span" color="gray.400" minW={0} ml="16px" overflowWrap="anywhere" whiteSpace="normal">
                      {formatSummary(row.node, programmingLanguageId)}
                    </Box>
                  </Box>
                </Td>
              </Tr>
            ) : (
              <Tr key={row.id}>
                <Td fontFamily="mono" pl={`${32 + row.depth * 16}px`} py="8px">
                  {row.label}
                </Td>
                <Td isNumeric fontFamily="mono" py="8px">
                  {row.text}
                </Td>
              </Tr>
            )
          )}
        </Tbody>
      </Table>
    </TableContainer>
  );
};

const buildDisplayRows = (
  traceItemVars: TraceItemVariable,
  referenceVars: Record<string, DisplayNode>,
  expandedPaths: Record<string, boolean>,
  programmingLanguageId: BrowserReadyLanguage
): DisplayRow[] => {
  const references = Object.entries(referenceVars);
  const referencePaths = new Set(references.flatMap(([name, node]) => collectPaths(name, node, programmingLanguageId)));
  const scalarRows = Object.entries(traceItemVars)
    .filter(([name]) => !referencePaths.has(name))
    .map(([label, value]): DisplayRow => ({
      kind: 'scalar',
      id: JSON.stringify(label),
      label,
      text: Array.isArray(value) ? value.join(', ') : formatTraceValue(value, programmingLanguageId),
      depth: 0,
    }));
  return [
    ...scalarRows,
    ...references.flatMap(([label, node]) =>
      buildReferenceRows(JSON.stringify(label), label, node, 0, expandedPaths, programmingLanguageId)
    ),
  ];
};

const buildReferenceRows = (
  id: string,
  label: string,
  node: DisplayNode,
  depth: number,
  expandedPaths: Record<string, boolean>,
  programmingLanguageId: BrowserReadyLanguage
): DisplayRow[] => {
  if (node.kind === 'value') {
    return [{ kind: 'scalar', id, label, text: formatScalar(node, programmingLanguageId), depth }];
  }

  const expanded = expandedPaths[id] ?? label === (['python', 'c'].includes(programmingLanguageId) ? 'self' : 'this');
  const row: DisplayRow = { kind: 'reference', id, label, node, depth, expanded };
  if (!expanded) return [row];
  return [
    row,
    ...node.entries.flatMap(([key, child]) =>
      buildReferenceRows(
        `${id},${JSON.stringify(key)}`,
        childLabel(label, node.kind, key, programmingLanguageId),
        child,
        depth + 1,
        expandedPaths,
        programmingLanguageId
      )
    ),
  ];
};

const collectPaths = (path: string, node: DisplayNode, programmingLanguageId: BrowserReadyLanguage): string[] => {
  if (node.kind === 'value') return [path];
  return [
    path,
    ...node.entries.flatMap(([key, child]) =>
      collectPaths(rawChildPath(path, node.kind, key, programmingLanguageId), child, programmingLanguageId)
    ),
  ];
};

const UNQUOTED_ARRAY_INDEX = /^(?:0|[1-9]\d*)$/;
const QUOTED_OBJECT_KEY = /[.[\]"'\\\s\p{Cc}]/u;

const childLabel = (
  label: string,
  kind: 'object' | 'array',
  key: string,
  programmingLanguageId: BrowserReadyLanguage
): string => {
  if (kind === 'array') {
    return UNQUOTED_ARRAY_INDEX.test(key) || key === '…' ? `${label}[${key}]` : `${label}[${JSON.stringify(key)}]`;
  }
  if (isCSelf(label, programmingLanguageId)) return `${label}->${key}`;
  return key.length > 0 && !QUOTED_OBJECT_KEY.test(key) ? `${label}.${key}` : `${label}[${JSON.stringify(key)}]`;
};

const rawChildPath = (
  path: string,
  kind: 'object' | 'array',
  key: string,
  programmingLanguageId: BrowserReadyLanguage
): string => {
  if (kind === 'array') return `${path}[${key}]`;
  return isCSelf(path, programmingLanguageId) ? `${path}->${key}` : `${path}.${key}`;
};

/** The C courses name a pointer to the struct that a function works on `self`, whose scalar members the trace also names so. */
const isCSelf = (path: string, programmingLanguageId: BrowserReadyLanguage): boolean =>
  programmingLanguageId === 'c' && path === 'self';

const formatSummary = (node: DisplayNode, programmingLanguageId: BrowserReadyLanguage): string => {
  if (node.kind === 'value') return formatScalar(node, programmingLanguageId);
  if (node.entries.length === 0) return node.kind === 'array' ? '[]' : '{}';
  if (node.kind === 'array') return formatPreview(node, programmingLanguageId);
  return node.entries.map(([key, child]) => `${key}=${formatPreview(child, programmingLanguageId)}`).join(', ');
};

const formatPreview = (node: DisplayNode, programmingLanguageId: BrowserReadyLanguage, depth = 0): string => {
  if (node.kind === 'value') return formatScalar(node, programmingLanguageId);
  if (depth >= 2) return node.kind === 'array' ? '[…]' : '{…}';
  const preview = node.entries
    .slice(0, 3)
    .map(([key, child]) => `${key}=${formatPreview(child, programmingLanguageId, depth + 1)}`)
    .join(', ');
  const suffix = node.entries.length > 3 ? ', …' : '';
  return node.kind === 'array' ? `[${preview}${suffix}]` : `{${preview}${suffix}}`;
};

const formatScalar = (
  { value, verbatim }: Extract<DisplayNode, { kind: 'value' }>,
  programmingLanguageId: BrowserReadyLanguage
): string =>
  typeof value === 'string' && !verbatim ? JSON.stringify(value) : formatTraceValue(value, programmingLanguageId);
