/**
 * The administrators' emails, from a comma-separated list such as `ADMIN_EMAILS`: each trimmed and in lower case, so that an
 * email matches whatever its case, as accounts do. An empty entry is no email.
 */
export function parseAdminEmails(list: string): ReadonlySet<string> {
  return new Set(
    list
      .split(',')
      .map(email => email.trim().toLowerCase())
      .filter(email => email !== ''),
  );
}

/** Whether the account with `email` is an administrator, whose email is among `admins`, whatever its case. */
export function isAdministrator(admins: ReadonlySet<string>, email: string): boolean {
  return admins.has(email.toLowerCase());
}
