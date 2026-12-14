'use client';

import { useState } from 'react';

import { Box, Button, HStack, Text, VStack } from '@/infrastructures/useClient/chakra';
import type { SqlClause, SqlClauseTable } from '@/sql/execute';

import { SqlTable } from './SqlTable';

/** The labels of the clauses, except the row limit, which is labeled by the keyword it starts with. */
const CLAUSE_LABELS: Record<Exclude<SqlClause, 'limit'>, string> = {
  from: 'FROM',
  where: 'WHERE',
  groupBy: 'GROUP BY',
  having: 'HAVING',
  select: 'SELECT',
  distinct: 'DISTINCT',
  orderBy: 'ORDER BY',
};

const CLAUSE_DESCRIPTIONS: Record<SqlClause, string> = {
  from: 'FROM 句が、元になる表を読み込みます。',
  where: 'WHERE 句が、条件に合わない行（取り消し線の行）を取り除きます。',
  groupBy: 'GROUP BY 句が、指定した列の値が同じ行を 1 つのグループにまとめます。同じ色の行が 1 つのグループです。',
  having: 'HAVING 句が、条件に合わないグループ（取り消し線の行）を取り除きます。',
  select: 'SELECT 句が、取り出す列を選んで計算します。グループは 1 行ずつにまとまります。',
  distinct: 'DISTINCT が、すべての列の値が同じ行（取り消し線の行）を 1 行だけ残して取り除きます。',
  orderBy: 'ORDER BY 句が、行を並べ替えます。',
  limit: 'LIMIT や OFFSET が、取り出す行の数を絞ります（取り消し線の行は取り除かれた行です）。',
};

interface Props {
  /** The SQL that was run, whose clauses `clauses` point into. */
  query: string;
  clauses: SqlClauseTable[];
}

/** Steps through the tables that the clauses of a SELECT leave, in the order SQL evaluates them. */
export const SqlClauseTrace: React.FC<Props> = ({ query, clauses }) => {
  const [step, setStep] = useState(0);
  const current = clauses[step];
  return (
    <VStack align="stretch" spacing={4}>
      <HStack flexWrap="wrap" spacing={2}>
        {clauses.map((table, index) => (
          <HStack key={table.clause} spacing={2}>
            {index > 0 && <Text color="gray.400">→</Text>}
            <Button
              colorScheme={index === step ? 'brand' : undefined}
              fontFamily="mono"
              size="sm"
              variant={index === step ? 'solid' : 'outline'}
              onClick={() => setStep(index)}
            >
              {labelOf(table, query)}
            </Button>
          </HStack>
        ))}
      </HStack>
      <Box
        as="pre"
        bg="gray.50"
        borderColor="gray.200"
        borderRadius="md"
        borderWidth={1}
        fontFamily="mono"
        fontSize="sm"
        overflowX="auto"
        px={4}
        py={3}
        whiteSpace="pre-wrap"
      >
        {query.slice(0, current.start)}
        <Box as="mark" bg="yellow.200" borderRadius="sm">
          {query.slice(current.start, current.end)}
        </Box>
        {query.slice(current.end)}
      </Box>
      <Text>{CLAUSE_DESCRIPTIONS[current.clause]}</Text>
      <SqlTable columns={current.columns} marks={current.rows} rows={current.rows.map(({ cells }) => cells)} />
      <HStack spacing={3}>
        <Button isDisabled={step === 0} size="sm" onClick={() => setStep(step - 1)}>
          ← 前の句
        </Button>
        <Button isDisabled={step === clauses.length - 1} size="sm" onClick={() => setStep(step + 1)}>
          次の句 →
        </Button>
      </HStack>
    </VStack>
  );
};

function labelOf({ clause, start, end }: SqlClauseTable, query: string): string {
  if (clause !== 'limit') return CLAUSE_LABELS[clause];
  return /^[a-z]+/i.exec(query.slice(start, end))?.[0].toUpperCase() ?? 'LIMIT';
}
