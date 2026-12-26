'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePathname, useRouter } from 'next/navigation';
import NextTopLoader from 'nextjs-toploader';
import { type PropsWithChildren, Suspense, use } from 'react';
import { browser } from 'react-dom';
import { SuperTokensWrapper } from 'supertokens-auth-react';

import { ChakraProvider, useTheme } from '@/infrastructures/useClient/chakra';
import { theme } from '@/theme';

import { appInfo } from '../../infrastructures/supertokens/appInfo';
import { ensureSuperTokensReactInit, setRouter } from '../../infrastructures/supertokens/frontendConfig';
import { backendTrpcReact, backendTrpcReactClient } from '../../infrastructures/trpcBackend/client';

ensureSuperTokensReactInit();

const queryClient = new QueryClient();

export const Providers: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pathname = usePathname() || globalThis.location.pathname;
  setRouter(useRouter(), pathname);
  const { websiteBasePath } = appInfo;
  const isAuth = pathname === websiteBasePath || pathname.startsWith(`${websiteBasePath}/`);
  const page = (
    <ChakraProvider theme={theme}>
      <PageTransitionProgressBar />
      {children}
    </ChakraProvider>
  );

  return (
    <SuperTokensWrapper>
      <backendTrpcReact.Provider client={backendTrpcReactClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          {isAuth ? (
            <Suspense>
              <BrowserAuthPage>{page}</BrowserAuthPage>
            </Suspense>
          ) : (
            page
          )}
        </QueryClientProvider>
      </backendTrpcReact.Provider>
    </SuperTokensWrapper>
  );
};

// Include Chakra's global styles in the boundary so hydration does not encounter inline server styles.
const BrowserAuthPage: React.FC<PropsWithChildren> = ({ children }) => {
  use(browser('SuperTokens is initialized in the browser.'));
  return children;
};

const PageTransitionProgressBar: React.FC = () => {
  const theme = useTheme() as { colors: { brand: Record<number, string> } };

  return <NextTopLoader color={theme.colors.brand[500]} shadow={false} showSpinner={false} />;
};
