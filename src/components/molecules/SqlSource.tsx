import { Box } from '@/infrastructures/useClient/chakra';

interface Props {
  sql: string;
  /** The part to frame, as offsets in UTF-16 code units. */
  frame?: { start: number; end: number };
}

export const SqlSource: React.FC<Props> = ({ sql, frame }) => (
  <Box
    as="pre"
    bg="gray.50"
    borderColor="gray.200"
    borderRadius="md"
    borderWidth={1}
    fontFamily="mono"
    fontSize="sm"
    lineHeight="tall"
    overflowX="auto"
    px={4}
    py={3}
    whiteSpace="pre-wrap"
  >
    {frame ? (
      <>
        {sql.slice(0, frame.start)}
        <Box as="mark" bg="none" borderRadius="sm" outline="2px solid" outlineColor="red.500" outlineOffset="2px">
          {sql.slice(frame.start, frame.end)}
        </Box>
        {sql.slice(frame.end)}
      </>
    ) : (
      sql
    )}
  </Box>
);
