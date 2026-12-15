import { DefaultFooter } from '@/components/organisms/DefaultFooter';
import { DefaultHeader } from '@/components/organisms/DefaultHeader';
import { Container } from '@/infrastructures/useClient/chakra';
import type { LayoutComponent } from '@/types';

/** Lays out the public problems as the course pages are laid out, so that both look the same. */
const PublicProblemsLayout: LayoutComponent = ({ children }) => (
  <>
    <DefaultHeader />
    {/* Without a Suspense boundary around the page, notFound() in it still decides the HTTP status. */}
    <Container pb={16} pt={6}>
      {children}
    </Container>
    <DefaultFooter />
  </>
);

export default PublicProblemsLayout;
