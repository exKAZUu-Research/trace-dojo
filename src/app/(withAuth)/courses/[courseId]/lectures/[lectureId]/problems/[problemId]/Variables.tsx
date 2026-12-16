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
import type { DisplayNode, TraceItemVariable } from '../../../../../../../../problems/trace';

interface VariablesProps {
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
                      {row.label}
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
  expandedPaths: Record<string, boolean>
): DisplayRow[] => {
  const references = Object.entries(referenceVars);
  const referencePaths = new Set(references.flatMap(([name, node]) => collectPaths(name, node)));
  const rows: DisplayRow[] = Object.entries(traceItemVars)
    .filter(([name]) => !referencePaths.has(name))
    .map(([label, value]) => ({
      kind: 'scalar',
      id: scalarRowId(label),
      label,
      text: Array.isArray(value) ? value.join(', ') : String(value),
      depth: 0,
    }));

  for (const [label, node] of references) {
    appendReferenceRows(rows, referenceRootId(label), label, node, 0, expandedPaths);
  }
  return rows;
};

const appendReferenceRows = (
  rows: DisplayRow[],
  id: string,
  label: string,
  node: DisplayNode,
  depth: number,
  expandedPaths: Record<string, boolean>
): void => {
  if (node.kind === 'value') {
    rows.push({ kind: 'scalar', id, label, text: formatScalar(node), depth });
    return;
  }

  const expanded = expandedPaths[id] ?? (depth === 0 && label === 'this');
  rows.push({ kind: 'reference', id, label, node, depth, expanded });
  if (!expanded) return;
  const occurrences = new Map<string, number>();
  for (const [key, child] of node.entries) {
    const occurrence = occurrences.get(key) ?? 0;
    occurrences.set(key, occurrence + 1);
    appendReferenceRows(
      rows,
      childRowId(id, node.kind, key, occurrence),
      childLabel(label, node.kind, key),
      child,
      depth + 1,
      expandedPaths
    );
  }
};

const collectPaths = (path: string, node: DisplayNode): string[] => {
  if (node.kind === 'value') return [path];
  return [path, ...node.entries.flatMap(([key, child]) => collectPaths(rawChildPath(path, node.kind, key), child))];
};

const scalarRowId = (name: string): string => `v:${JSON.stringify(name)}`;

const referenceRootId = (name: string): string => `r:${JSON.stringify(name)}`;

const childRowId = (parentId: string, kind: 'object' | 'array', key: string, occurrence: number): string =>
  `${parentId},${kind === 'array' ? 'a' : 'o'}:${JSON.stringify(key)}${occurrence > 0 ? `#${occurrence}` : ''}`;

const UNQUOTED_ARRAY_INDEX = /^(?:0|[1-9]\d*)$/;
const QUOTED_OBJECT_KEY = /[.[\]"'\\\s\p{Cc}]/u;

const childLabel = (label: string, kind: 'object' | 'array', key: string): string => {
  if (kind === 'array') {
    return UNQUOTED_ARRAY_INDEX.test(key) || key === '…' ? `${label}[${key}]` : `${label}[${JSON.stringify(key)}]`;
  }
  return key.length > 0 && !QUOTED_OBJECT_KEY.test(key) ? `${label}.${key}` : `${label}[${JSON.stringify(key)}]`;
};

const rawChildPath = (path: string, kind: 'object' | 'array', key: string): string =>
  kind === 'array' ? `${path}[${key}]` : `${path}.${key}`;

const formatSummary = (node: DisplayNode): string => {
  if (node.kind === 'value') return formatScalar(node);
  if (node.entries.length === 0) return node.kind === 'array' ? '[]' : '{}';
  if (node.kind === 'array') return formatPreview(node);
  return node.entries.map(([key, child]) => `${key}=${formatPreview(child)}`).join(', ');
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
