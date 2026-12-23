import type { Metadata } from 'next';

import { postgresqlProblemSet } from '@/problems/sql/postgresql/problemSet';
import type { LayoutComponent } from '@/types';

export const metadata: Metadata = {
  title: postgresqlProblemSet.title,
};

const PostgresqlProblemsLayout: LayoutComponent = ({ children }) => children;

export default PostgresqlProblemsLayout;
