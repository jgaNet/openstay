/** What a sign-in checks an email and a password against. Never shown to anyone. */
export interface AccountCredentials {
  id: string;
  passwordHash: string;
}
