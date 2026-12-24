import { useEffect, useState } from 'preact/hooks';

import type { Signed } from '@web/components/molecules/SignedBox';
import { S } from '@web/lib/akoste';

/** Who this device is signed in as already (GET /accounts/me with the token kept), on a sign-in page; a token gone is forgotten. */
export function useSignedAlready(): Signed | null {
  const [signed, setSigned] = useState<Signed | null>(null);
  useEffect(() => {
    const existing = S().api ? S().token.get() : null;
    if (!existing) return;
    S()
      .call<Signed>('/accounts/me', { auth: existing })
      .then(me => {
        if (me.status === 200 && me.data) setSigned(me.data);
        else S().token.clear();
      });
  }, []);
  return signed;
}
