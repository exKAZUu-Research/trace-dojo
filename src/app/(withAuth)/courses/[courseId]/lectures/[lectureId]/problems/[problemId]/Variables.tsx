import type React from 'react';
import { useImmer } from 'use-immer';

import {
  Box,
  Table,
  TableContainer,
  Tbody,
  Td,
  Th,
  Thead,
  Tr,
} from '../../../../../../../../infrastructures/useClient/chakra';
import type { DisplayEntry, DisplayNode, TraceItemVariable } from '../../../../../../../../problems/trace';

interface VariablesProps {
  traceItemVars: TraceItemVariable;
  referenceVars?: Record<string, DisplayNode>;
}

type DisplayRow =
  | { kind: 'scalar'; id: string; path: string; depth: number; text: string }
  | {
      kind: 'reference';
      id: string;
      path: string;
      depth: number;
      node: Extract<DisplayNode, { kind: 'object' | 'array' }>;
      expanded: boolean;
    };

interface ReferenceTarget {
  path: string;
  segments: readonly string[];
  node: DisplayNode;
  depth: number;
}

export const Variables: React.FC<VariablesProps> = ({ traceItemVars, referenceVars = {} }) => {
  const [expandedPaths, updateExpandedPaths] = useImmer<Record<string, boolean>>({});
  const rows = buildDisplayRows(traceItemVars, referenceVars, expandedPaths);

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
                      {row.path}
                    </Box>
                    <Box as="span" color="gray.400" minW={0} ml="16px" overflowWrap="anywhere" whiteSpace="normal">
                      {formatSummary(row.node)}
                    </Box>
                  </Box>
                </Td>
              </Tr>
            ) : (
              <Tr key={row.id}>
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
  expandedPaths: Record<string, boolean>
): DisplayRow[] => {
  const references = Object.entries(referenceVars);
  const referencePaths = new Set(references.flatMap(([name, node]) => collectPaths(name, node)));
  const rows: DisplayRow[] = Object.entries(traceItemVars)
    .filter(([name]) => !referencePaths.has(name))
    .map(([path, value]) => ({
      kind: 'scalar',
      id: JSON.stringify(['scalar', path]),
      path,
      text: Array.isArray(value) ? value.join(', ') : String(value),
      depth: 0,
    }));

  for (const [path, node] of references) {
    appendReferenceRows(rows, { path, segments: [path], node, depth: 0 }, expandedPaths);
  }
  return rows;
};

const appendReferenceRows = (
  rows: DisplayRow[],
  { path, segments, node, depth }: ReferenceTarget,
  expandedPaths: Record<string, boolean>
): void => {
  const id = JSON.stringify(segments);
  if (node.kind === 'value') {
    rows.push({ kind: 'scalar', id, path, text: formatScalar(node), depth });
    return;
  }

  const expanded = expandedPaths[id] ?? (depth === 0 && path === 'this');
  rows.push({ kind: 'reference', id, path, node, depth, expanded });
  if (!expanded) return;
  for (const [key, child] of node.entries) {
    appendReferenceRows(
      rows,
      {
        path: childPath(path, node.kind, key),
        segments: [...segments, `${node.kind}:${key}`],
        node: child,
        depth: depth + 1,
      },
      expandedPaths
    );
  }
};

const collectPaths = (path: string, node: DisplayNode): string[] => {
  if (node.kind === 'value') return [path];
  return [path, ...node.entries.flatMap(([key, child]) => collectPaths(rawChildPath(path, node.kind, key), child))];
};

const rawChildPath = (path: string, kind: 'object' | 'array', key: string): string =>
  kind === 'array' ? `${path}[${key}]` : `${path}.${key}`;

const childPath = (path: string, kind: 'object' | 'array', key: string): string => {
  if (kind === 'array') return `${path}[${key}]`;
  return key.length === 0 || /[.[\]]/.test(key) ? `${path}[${JSON.stringify(key)}]` : `${path}.${key}`;
};

const MAX_OBJECT_SUMMARY_ENTRIES = 12;
const MAX_OBJECT_SUMMARY_LENGTH = 240;
const graphemeSegmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

const formatSummary = (node: DisplayNode): string => {
  if (node.kind === 'value') return formatScalar(node);
  if (node.entries.length === 0) return node.kind === 'array' ? '[]' : '{}';
  return node.kind === 'array' ? formatPreview(node) : formatObjectSummary(node.entries);
};

const formatObjectSummary = (entries: DisplayEntry[]): string => {
  let summary = '';
  for (const [key, child] of entries.slice(0, MAX_OBJECT_SUMMARY_ENTRIES)) {
    const next = `${summary ? `${summary}, ` : ''}${key}=${formatPreview(child)}`;
    if (next.length > MAX_OBJECT_SUMMARY_LENGTH) {
      return summary ? `${summary}, …` : `${truncateGraphemes(next, MAX_OBJECT_SUMMARY_LENGTH)}…`;
    }
    summary = next;
  }
  return entries.length > MAX_OBJECT_SUMMARY_ENTRIES ? `${summary}, …` : summary;
};

const truncateGraphemes = (text: string, maxLength: number): string => {
  let end = 0;
  for (const { index, segment } of graphemeSegmenter.segment(text)) {
    if (index + segment.length > maxLength) break;
    end = index + segment.length;
  }
  return text.slice(0, end);
};

const formatPreview = (node: DisplayNode, depth = 0): string => {
  if (node.kind === 'value') return formatScalar(node);
  if (depth >= 2) return node.kind === 'array' ? '[…]' : '{…}';
  const preview = node.entries
    .slice(0, 3)
    .map(([key, child]) => `${key}=${formatPreview(child, depth + 1)}`)
    .join(', ');
  const suffix = node.entries.length > 3 ? ', …' : '';
  return node.kind === 'array' ? `[${preview}${suffix}]` : `{${preview}${suffix}}`;
};

const formatScalar = ({ value, verbatim }: Extract<DisplayNode, { kind: 'value' }>): string =>
  typeof value === 'string' && !verbatim ? JSON.stringify(value) : String(value);
