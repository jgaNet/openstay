/**
 * What an account is when it is stored: its fields as plain values, and the version it was read at. A closed account
 * keeps no email and no password (both null), and says when it closed (docs/adr/0051).
 */
export interface AccountSnapshot {
  id: string;
  email: string | null;
  passwordHash: string | null;
  roles: string[];
  closedAt: string | null;
  version: number;
}
