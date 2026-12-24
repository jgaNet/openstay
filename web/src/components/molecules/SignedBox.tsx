import { words } from '@web/lib/akoste';

export type Signed = { email: string; roles?: string[] };

/** Who is signed in on this device already (`#signed`), on the sign-in and sign-up pages: their email, their roles. */
export function SignedBox({
  signed,
  copy,
}: {
  signed: Signed | null;
  copy: { signedIn: string; account: string; signOut: string };
}) {
  const T = words();
  return (
    <div id="signed" class="signed" hidden={!signed}>
      <p>
        <b>{copy.signedIn}</b>
      </p>
      <p class="who">{signed?.email}</p>
      <p class="roles-line muted">{signed ? T.rolesLine(signed.roles || []) : null}</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <a class="pill-btn primary" href="../account/">
          {copy.account}
        </a>
        <button class="linkbtn" id="signout" type="button">
          {copy.signOut}
        </button>
      </div>
    </div>
  );
}
