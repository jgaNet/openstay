/** What an account is when it is stored: its fields as plain values, and the version it was read at. */
export interface AccountSnapshot {
  id: string;
  email: string;
  passwordHash: string;
  roles: string[];
  version: number;
}
