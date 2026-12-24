import type { TableRowProps } from '@chakra-ui/react';

import {
  Box,
  Button,
  Code,
  Table,
  TableContainer,
  Tbody,
  Td,
  Text,
  Th,
  Thead,
  Tr,
  VStack,
} from '@/infrastructures/useClient/chakra';
import type { SqlRowsDifferences } from '@/problems/sql/differences';
import type { StepRow } from '@/problems/sql/steps/columns';
import type { SqlRows } from '@/sql/compare';
import type { SqlCell } from '@/sql/execute';

type RowMark = Omit<StepRow, 'cells'>;

/** The backgrounds that tell apart the groups of `GROUP BY`, in turn. */
const GROUP_COLORS = ['blue.50', 'orange.50', 'green.50', 'purple.50', 'yellow.50', 'pink.50'];

/** What pressing a row does. */
interface RowButton {
  label: string;
  isPressed?: boolean;
  onPress: () => void;
}

interface Props extends SqlRows {
  /** The table's name, shown above it. */
  name?: string;
  /** Where the table differs from the one it should equal, which is marked. */
  differences?: SqlRowsDifferences;
  /** For each row, the group it belongs to and whether a clause dropped or picked it, which are shown. */
  marks?: readonly RowMark[];
  /** Makes rows pressable, each with a button in front for keyboards. */
  rowButton?: (rowIndex: number) => RowButton;
  /** Shows a cell in place of its value, unless it returns `undefined`. */
  renderCell?: (rowIndex: number, columnIndex: number) => React.ReactNode;
}

export const SqlTable: React.FC<Props> = ({ name, columns, rows, differences, marks, rowButton, renderCell }) => (
  <VStack align="stretch" spacing={1}>
    {name && (
      <Text fontSize="sm">
        表 <Code>{name}</Code>
      </Text>
    )}
    <TableContainer borderColor={differences?.columnsDiffer ? 'red.400' : 'gray.200'} borderRadius="md" borderWidth={1}>
      <Table bg="white" size="sm">
        <Thead bg="gray.50">
          <Tr>
            {rowButton && <Th w={0} />}
            {columns.map((column, index) => (
              <Th key={index} fontFamily="mono" fontSize="sm" textTransform="none">
                {column}
              </Th>
            ))}
          </Tr>
        </Thead>
        <Tbody>
          {rows.map((row, rowIndex) => (
            <Row key={rowIndex} button={rowButton?.(rowIndex)} mark={marks?.[rowIndex]}>
              {row.map((cell, columnIndex) => (
                <Td
                  key={columnIndex}
                  bg={differences?.cells[rowIndex]?.[columnIndex] ? 'red.100' : undefined}
                  fontFamily="mono"
                  isNumeric={isNumber(cell)}
                >
                  {renderCell?.(rowIndex, columnIndex) ?? <SqlCellValue cell={cell} />}
                </Td>
              ))}
            </Row>
          ))}
          {rows.length === 0 && (
            <Tr>
              <Td color="gray.500" colSpan={Math.max(1, columns.length + (rowButton ? 1 : 0))}>
                （行がありません）
              </Td>
            </Tr>
          )}
        </Tbody>
      </Table>
    </TableContainer>
    {differences?.columnsDiffer && (
      <Text color="red.600" fontSize="sm">
        列が目標の表と違います。
      </Text>
    )}
    {differences && differences.missingRows > 0 && (
      <Text color="red.600" fontSize="sm">
        目標の表にある行のうち、{differences.missingRows} 行が足りません。
      </Text>
    )}
  </VStack>
);

interface RowProps {
  mark: RowMark | undefined;
  button: RowButton | undefined;
  children: React.ReactNode;
}

const Row: React.FC<RowProps> = ({ mark, button, children }) => {
  if (!button) return <Tr {...rowStyleOf(mark)}>{children}</Tr>;
  const { label, isPressed, onPress } = button;
  return (
    <Tr {...rowStyleOf(mark)} _hover={{ boxShadow: 'outline' }} cursor="pointer" onClick={onPress}>
      {/* A press of the button reaches the row, which handles it. */}
      <Td>
        <Button
          aria-pressed={isPressed}
          colorScheme={isPressed ? 'blue' : undefined}
          size="xs"
          variant={isPressed ? 'solid' : 'outline'}
        >
          {label}
        </Button>
      </Td>
      {children}
    </Tr>
  );
};

export const SqlCellValue: React.FC<{ cell: SqlCell }> = ({ cell }) =>
  cell === null ? (
    <Box as="span" color="gray.500" fontStyle="italic">
      NULL
    </Box>
  ) : (
    cellText(cell)
  );

function rowStyleOf(mark: RowMark | undefined): TableRowProps {
  return {
    bg: mark?.targeted
      ? 'yellow.100'
      : mark?.group === undefined
        ? undefined
        : GROUP_COLORS[mark.group % GROUP_COLORS.length],
    ...(mark?.removed && { color: 'gray.400', textDecoration: 'line-through' }),
  };
}

function isNumber(cell: SqlCell): boolean {
  return typeof cell === 'number' || typeof cell === 'bigint' || (cell !== null && typeof cell === 'object');
}

function cellText(cell: Exclude<SqlCell, null>): string {
  return typeof cell === 'object' ? cell.decimal : String(cell);
}
