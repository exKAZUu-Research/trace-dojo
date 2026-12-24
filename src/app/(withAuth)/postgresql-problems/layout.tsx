import type { Metadata } from 'next';

import type { LayoutComponent } from '@/types';

export const metadata: Metadata = {
  title: 'PostgreSQL の問題集',
};

const PostgresqlProblemsLayout: LayoutComponent = ({ children }) => children;

export default PostgresqlProblemsLayout;
