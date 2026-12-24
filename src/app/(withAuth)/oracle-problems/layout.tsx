import type { Metadata } from 'next';

import { oracleProblemSet } from '@/problems/sql/oracle/problemSet';
import type { LayoutComponent } from '@/types';

export const metadata: Metadata = {
  title: oracleProblemSet.title,
};

const OracleProblemsLayout: LayoutComponent = ({ children }) => children;

export default OracleProblemsLayout;
