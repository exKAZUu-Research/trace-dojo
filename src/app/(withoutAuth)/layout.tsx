import { DefaultFooter } from '@/components/organisms/DefaultFooter';
import { DefaultHeader } from '@/components/organisms/DefaultHeader';
import { Container } from '@/infrastructures/useClient/chakra';
import type { LayoutComponent } from '@/types';

const DefaultLayout: LayoutComponent = ({ children }) => {
  return (
    <>
      <DefaultHeader />
      {/* No <Suspense> around the page: the response would start streaming with status 200 before the page runs,
          so its notFound() and redirect() could no longer set the status. */}
      <Container pb={16} pt={12}>
        {children}
      </Container>
      <DefaultFooter />
    </>
  );
};

export default DefaultLayout;
