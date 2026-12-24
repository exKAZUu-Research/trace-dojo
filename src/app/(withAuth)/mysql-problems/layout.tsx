import type { Metadata } from 'next';

import { mysqlProblemSet } from '@/problems/sql/mysql/problemSet';
import type { LayoutComponent } from '@/types';

export const metadata: Metadata = {
  title: mysqlProblemSet.title,
};

const MysqlProblemsLayout: LayoutComponent = ({ children }) => children;

export default MysqlProblemsLayout;
