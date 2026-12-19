import type { Metadata } from 'next';

import type { LayoutComponent } from '@/types';

export const metadata: Metadata = {
  title: 'SQL の問題',
  robots: { index: false, follow: false },
};

const SqlProblemsLayout: LayoutComponent = ({ children }) => children;

export default SqlProblemsLayout;
