/** A link as the account reads it on its page: where the identity comes from, which identity, since when. */
export interface AccountLinkView {
  id: string;
  issuer: string;
  subject: string;
  linkedAt: string;
}
