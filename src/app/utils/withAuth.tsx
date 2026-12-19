import type { NextPage } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import SuperTokensNode from 'supertokens-node';

import { SessionAuthForNextJs } from '@/components/molecules/SessionAuthForNextJs';
import { TryRefreshComponent } from '@/components/molecules/TryRefreshComponent';
import { AuthContextProvider } from '@/contexts/AuthContext';
import { getEmailFromSession } from '@/utils/session';
import type { SessionOnNode } from '@/utils/sessionOnNode';
import { getSessionOnServer } from '@/utils/sessionOnServer';

type MyAuthorizedNextPageOrLayoutWrapper<Params, SearchParams> = NextPage<{
  children?: React.ReactNode;
  params: Promise<Params & { locale: string }>;
  searchParams: Promise<SearchParams>;
}>;
export type MyAuthorizedNextPageOrLayout<
  Params = Record<string, never>,
  SearchParams = Record<string, never>,
> = (props: {
  children?: React.ReactNode;
  session: SessionOnNode;
  params: Params;
  searchParams: SearchParams;
}) => React.ReactNode | Promise<React.ReactNode>;

// https://supertokens.com/docs/thirdpartyemailpassword/nextjs/app-directory/protecting-route#using---presessionauthfornextjs-and-checking-for-sessions--pre
export function withAuthorizationOnServer<Props = Record<string, never>, Params = Record<string, never>>(
  // eslint-disable-next-line @typescript-eslint/naming-convention
  PageOrLayout: MyAuthorizedNextPageOrLayout<Props, Params>,
  options?: { admin: boolean }
): MyAuthorizedNextPageOrLayoutWrapper<Props, Params> {
  return async function WithAuthorizationOnServer(props) {
    const requestCookies = await cookies();
    const { error, hasToken, session } = await getSessionOnServer(requestCookies);

    if (error) console.warn('Failed to get session due to %o', error);

    if (!session) {
      /**
       * The `TryRefreshComponent` redirects to the auth page on the client, because only the client knows the
       * requested URL to come back to after signing in. With a token, it first tries to refresh the session;
       * without one, there is no session to refresh and the redirect must not depend on the refresh endpoint.
       *
       * To learn about why the 'key' attribute is required refer to: https://github.com/supertokens/supertokens-node/issues/826#issuecomment-2092144048
       */
      return <TryRefreshComponent key={Date.now()} hasToken={hasToken} />;
    }

    // https://supertokens.com/docs/thirdpartyemailpassword/user-roles/protecting-routes
    if (options?.admin) {
      const userInfo = await SuperTokensNode.getUser(session.superTokensUserId);
      if (!userInfo?.emails[0].endsWith('@internet.ac.jp')) notFound();
    }

    const [params, searchParams] = await Promise.all([props.params, props.searchParams]);
    // Called as a function, not rendered as an element, so that its notFound() and redirect() throw here and set the
    // response status: `SessionAuthForNextJs` renders nothing on the server, so an element below it would only
    // throw in the browser, after the response has been sent with status 200.
    const content = await PageOrLayout({ children: props.children, params, searchParams, session });

    return (
      <SessionAuthForNextJs>
        <AuthContextProvider
          currentEmail={await getEmailFromSession(session.superTokensUserId)}
          currentUserId={session.superTokensUserId}
        >
          {content}
        </AuthContextProvider>
      </SessionAuthForNextJs>
    );
  };
}
