'use client';

import type { NextPage } from 'next';
import { useEffect } from 'react';
import { redirectToAuth } from 'supertokens-auth-react';
import { EmailPasswordPreBuiltUI } from 'supertokens-auth-react/recipe/emailpassword/prebuiltui';
import { EmailVerificationPreBuiltUI } from 'supertokens-auth-react/recipe/emailverification/prebuiltui';
import SuperTokens from 'supertokens-auth-react/ui';

const AuthPage: NextPage = () => {
  const routableComponents = [EmailPasswordPreBuiltUI, EmailVerificationPreBuiltUI];
  const canHandleRoute = SuperTokens.canHandleRoute(routableComponents);

  useEffect(() => {
    if (!canHandleRoute) {
      void redirectToAuth({ redirectBack: false });
    }
  }, [canHandleRoute]);

  if (!canHandleRoute) return;

  return SuperTokens.getRoutingComponent(routableComponents);
};

export default AuthPage;
