import {
  Box,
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
import type { SqlRows } from '@/sql/compare';
import type { SqlCell } from '@/sql/execute';

interface Props extends SqlRows {
  /** The table's name, shown above it. */
  name?: string;
  /** Where the table differs from the one it should equal, which is marked. */
  differences?: SqlRowsDifferences;
}

export const SqlTable: React.FC<Props> = ({ name, columns, rows, differences }) => (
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
            {columns.map((column, index) => (
              <Th key={index} fontFamily="mono" fontSize="sm" textTransform="none">
                {column}
              </Th>
            ))}
          </Tr>
        </Thead>
        <Tbody>
          {rows.map((row, rowIndex) => (
            <Tr key={rowIndex}>
              {row.map((cell, columnIndex) => (
                <Td
                  key={columnIndex}
                  bg={differences?.cells[rowIndex]?.[columnIndex] ? 'red.100' : undefined}
                  fontFamily="mono"
                  isNumeric={isNumber(cell)}
                >
                  {cell === null ? (
                    <Box as="span" color="gray.500" fontStyle="italic">
                      NULL
                    </Box>
                  ) : (
                    cellText(cell)
                  )}
                </Td>
              ))}
            </Tr>
          ))}
          {rows.length === 0 && (
            <Tr>
              <Td color="gray.500" colSpan={Math.max(1, columns.length)}>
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

function isNumber(cell: SqlCell): boolean {
  return typeof cell === 'number' || typeof cell === 'bigint' || (cell !== null && typeof cell === 'object');
}

function cellText(cell: Exclude<SqlCell, null>): string {
  return typeof cell === 'object' ? cell.decimal : String(cell);
}
