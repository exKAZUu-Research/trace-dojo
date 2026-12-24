import type React from 'react';
import { useImmer } from 'use-immer';

import { Box, Table, TableContainer, Tbody, Td, Th, Thead, Tr } from '@/infrastructures/useClient/chakra';
import type { BrowserReadyLanguage } from '@/interpreter/browserReadyInterpreters';
import type { DisplayNode, TraceItemVariable, TraceScalar } from '@/problems/trace';

interface VariablesProps {
  programmingLanguageId: BrowserReadyLanguage;
  traceItemVars: TraceItemVariable;
  referenceVars?: Record<string, DisplayNode>;
}

type DisplayRow =
  | { kind: 'scalar'; path: string; depth: number; text: string }
  | {
      kind: 'reference';
      path: string;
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
              <Tr key={row.path}>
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
                        draft[row.path] = !row.expanded;
                      });
                    }}
                  >
                    <Box aria-hidden="true" as="span" flexShrink={0} w="16px">
                      {row.expanded ? '▾' : '▸'}
                    </Box>
                    <Box as="span" flexShrink={0}>
                      {row.path}
                    </Box>
                    <Box as="span" color="gray.400" minW={0} ml="16px" overflowWrap="anywhere" whiteSpace="normal">
                      {formatSummary(row.node, programmingLanguageId)}
                    </Box>
                  </Box>
                </Td>
              </Tr>
            ) : (
              <Tr key={row.path}>
                <Td fontFamily="mono" pl={`${32 + row.depth * 16}px`} py="8px">
                  {row.path}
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
  const rows: DisplayRow[] = Object.entries(traceItemVars)
    .filter(([name]) => !referencePaths.has(name))
    .map(([path, value]) => ({
      kind: 'scalar',
      path,
      text: Array.isArray(value) ? value.join(', ') : formatLiteral(value, programmingLanguageId),
      depth: 0,
    }));

  for (const [path, node] of references) appendReferenceRows(rows, path, node, 0, expandedPaths, programmingLanguageId);
  return rows;
};

const appendReferenceRows = (
  rows: DisplayRow[],
  path: string,
  node: DisplayNode,
  depth: number,
  expandedPaths: Record<string, boolean>,
  programmingLanguageId: BrowserReadyLanguage
): void => {
  if (node.kind === 'value') {
    rows.push({ kind: 'scalar', path, text: formatScalar(node, programmingLanguageId), depth });
    return;
  }

  const expanded = expandedPaths[path] ?? path === (['python', 'c'].includes(programmingLanguageId) ? 'self' : 'this');
  rows.push({ kind: 'reference', path, node, depth, expanded });
  if (!expanded) return;
  for (const [key, child] of Object.entries(node.entries)) {
    const entryPath = childPath(path, node.kind, key, programmingLanguageId);
    appendReferenceRows(rows, entryPath, child, depth + 1, expandedPaths, programmingLanguageId);
  }
};

const collectPaths = (path: string, node: DisplayNode, programmingLanguageId: BrowserReadyLanguage): string[] => {
  if (node.kind === 'value') return [path];
  return [
    path,
    ...Object.entries(node.entries).flatMap(([key, child]) =>
      collectPaths(childPath(path, node.kind, key, programmingLanguageId), child, programmingLanguageId)
    ),
  ];
};

const childPath = (
  path: string,
  kind: 'object' | 'array',
  key: string,
  programmingLanguageId: BrowserReadyLanguage
): string => {
  if (kind === 'array') return `${path}[${key}]`;
  // The C courses name a pointer to the struct that a function works on `self`, whose scalar members the trace also names so.
  return programmingLanguageId === 'c' && path === 'self' ? `self->${key}` : `${path}.${key}`;
};

const formatSummary = (node: DisplayNode, programmingLanguageId: BrowserReadyLanguage): string => {
  if (node.kind === 'value') return formatScalar(node, programmingLanguageId);
  const entries = Object.entries(node.entries);
  if (entries.length === 0) return node.kind === 'array' ? '[]' : '{}';
  if (node.kind === 'array') return formatPreview(node, programmingLanguageId);
  return entries.map(([key, child]) => `${key}=${formatPreview(child, programmingLanguageId)}`).join(', ');
};

const formatPreview = (node: DisplayNode, programmingLanguageId: BrowserReadyLanguage, depth = 0): string => {
  if (node.kind === 'value') return formatScalar(node, programmingLanguageId);
  if (depth >= 2) return node.kind === 'array' ? '[…]' : '{…}';
  const entries = Object.entries(node.entries);
  const preview = entries
    .slice(0, 3)
    .map(([key, child]) => `${key}=${formatPreview(child, programmingLanguageId, depth + 1)}`)
    .join(', ');
  const suffix = entries.length > 3 ? ', …' : '';
  return node.kind === 'array' ? `[${preview}${suffix}]` : `{${preview}${suffix}}`;
};

const formatScalar = (
  { value, verbatim }: Extract<DisplayNode, { kind: 'value' }>,
  programmingLanguageId: BrowserReadyLanguage
): string =>
  typeof value === 'string' && !verbatim ? JSON.stringify(value) : formatLiteral(value, programmingLanguageId);

const formatLiteral = (value: TraceScalar, programmingLanguageId: BrowserReadyLanguage): string => {
  if (programmingLanguageId === 'c' && value === null) return 'NULL';
  if (programmingLanguageId !== 'python') return String(value);
  if (value === null) return 'None';
  if (typeof value === 'boolean') return value ? 'True' : 'False';
  return String(value);
};
