import { DefaultFooter } from '@/components/organisms/DefaultFooter';
import { DefaultHeader } from '@/components/organisms/DefaultHeader';
import { Container } from '@/infrastructures/useClient/chakra';
import type { LayoutComponent } from '@/types';

const DefaultLayout: LayoutComponent = ({ children }) => {
  return (
    <>
      <DefaultHeader />
      {/* Without a Suspense boundary around the page, notFound() in it still decides the HTTP status. */}
      <Container pb={16} pt={12}>
        {children}
      </Container>
      <DefaultFooter />
    </>
  );
};

export default DefaultLayout;
