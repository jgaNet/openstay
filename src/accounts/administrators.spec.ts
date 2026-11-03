import { isAdministrator, parseAdminEmails } from './administrators';

describe('the administrators, from ADMIN_EMAILS', () => {
  it('reads a comma-separated list, ignoring spaces, capitals and empty entries', () => {
    const admins = parseAdminEmails(' Ops@Example.com ,, admin@example.com ,');

    expect([...admins].sort()).toEqual(['admin@example.com', 'ops@example.com']);
  });

  it('reads an empty list as no administrator at all', () => {
    expect(parseAdminEmails('').size).toBe(0);
    expect(isAdministrator(parseAdminEmails(''), 'admin@example.com')).toBe(false);
  });

  it('recognises an administrator’s email whatever its case, and no other', () => {
    const admins = parseAdminEmails('admin@example.com');

    expect(isAdministrator(admins, 'Admin@Example.com')).toBe(true);
    expect(isAdministrator(admins, 'admin@example.org')).toBe(false);
    expect(isAdministrator(admins, 'not-admin@example.com')).toBe(false);
  });
});
