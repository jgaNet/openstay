import { Client } from 'pg';

/**
 * A suite's own database, which the suite names to createApplication and to the helpers below: re-exported here, so that a suite,
 * which speaks HTTP, imports from the Bootstrap alone.
 */
export { createEphemeralUrl } from '@Architecture/Infrastructure/Postgres/ephemeral';

/**
 * For the suites: an administrator's account made the way production makes one (ADR 155). No account takes an address of
 * ADMIN_EMAILS by signing up, and only a verified address makes an administrator: an administrator signs up before the address is
 * listed, and verifies it. A suite's application is started with the address listed already, so the suite signs the administrator
 * up under `unlisted(email)`, through the API as anyone, then `listAdministrator` gives the account the listed address, verified,
 * in the suite's database.
 */
export const unlisted = (email: string): string => `unlisted.${email}`;

/**
 * Gives the account signed up under `unlisted(email)` the listed address `email`, verified, in the database `databaseUrl` names. A suite
 * that signs its administrator up again finds the address taken: the account it made first stays the administrator's.
 */
export async function listAdministrator(databaseUrl: string, email: string): Promise<void> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const listed = email.trim().toLowerCase();
    const { rowCount } = await client.query(
      `UPDATE accounts.accounts SET email = $1, email_verified = 1
        WHERE email = $2 AND NOT EXISTS (SELECT 1 FROM accounts.accounts WHERE email = $1)`,
      [listed, unlisted(listed)],
    );
    if (rowCount === 1) return;
    const { rows } = await client.query('SELECT id FROM accounts.accounts WHERE email = $1', [listed]);
    if (rows.length !== 1) throw new Error(`No account was signed up as ${unlisted(listed)}`);
  } finally {
    await client.end();
  }
}

/**
 * The address an account signs up with in a suite whose application lists `adminEmails`: an administrator's under `unlisted(email)`
 * the first time, any other as it is. After the sign-up, `listed` gives an administrator's account its address; any other's is left
 * as it is. An administrator signed up again is refused, as an address taken is, and signs in as the account made first.
 */
export function administratorSignUp(databaseUrl: string, adminEmails: string) {
  const administrators = adminEmails.split(',').map(email => email.trim().toLowerCase());
  const isAdministrator = (email: string) => administrators.includes(email.trim().toLowerCase());
  const done = new Set<string>();
  return {
    address: (email: string) =>
      isAdministrator(email) && !done.has(email.trim().toLowerCase()) ? unlisted(email) : email,
    listed: async (email: string) => {
      if (!isAdministrator(email) || done.has(email.trim().toLowerCase())) return;
      await listAdministrator(databaseUrl, email);
      done.add(email.trim().toLowerCase());
    },
  };
}

/**
 * Gives the account signed up under `from` the listed address `to`, not verified, in the database `databaseUrl` names: an address
 * listed before its account verified it, which makes no administrator (ADR 155).
 */
export async function listUnverified(databaseUrl: string, from: string, to: string): Promise<void> {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('UPDATE accounts.accounts SET email = $1, email_verified = 0 WHERE email = $2', [
      to.trim().toLowerCase(),
      from.trim().toLowerCase(),
    ]);
  } finally {
    await client.end();
  }
}
