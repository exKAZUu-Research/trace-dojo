import type { Metadata } from 'next';

import { sqliteProblemSet } from '@/problems/sql/sqlite/problemSet';
import type { LayoutComponent } from '@/types';

export const metadata: Metadata = {
  title: sqliteProblemSet.title,
};

const SqliteProblemsLayout: LayoutComponent = ({ children }) => children;

export default SqliteProblemsLayout;
