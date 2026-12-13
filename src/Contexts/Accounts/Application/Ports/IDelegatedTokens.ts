/**
 * What a token the authorization server issued proves, once its signature, its issuer, its audience and its time were checked
 * (ADR 103): who the person is to the issuer, what the issuer says of their email, which client the token was issued to and
 * what it was allowed. The transport keeps the client and the scopes (ADR 104); the domain sees the subject and the email.
 */
export interface DelegatedClaims {
  issuer: string;
  subject: string;
  /** The email the issuer carries for the person, null when the token carries none. */
  email: string | null;
  /** Whether the issuer vouches for that email. */
  emailVerified: boolean;
  /** The client the token was issued to, null when the token does not say. */
  clientId: string | null;
  scopes: string[];
  expiresAt: Date;
  /** The token's own id, null when it carries none. */
  tokenId: string | null;
  /**
   * When Port Ouvert itself issued the token (ADR 137): the subject is the account's id, and this is the account's session epoch
   * when the person signed in, which must still be the account's for the token to stand. Absent for another issuer's token,
   * whose subject is that issuer's and is linked to an account (ADR 103).
   */
  sessionEpoch?: number;
}

/**
 * The tokens an authorization server issues for Port Ouvert's resource: one Port Ouvert does not write (ADR 103), or Port Ouvert's own
 * (ADR 137), each verified against its issuer's keys, for Port Ouvert's audience and no other. A token that proves nothing answers null, whatever the
 * reason; the transport then leaves the caller anonymous.
 */
export interface IDelegatedTokens {
  verify(token: string): Promise<DelegatedClaims | null>;
}
