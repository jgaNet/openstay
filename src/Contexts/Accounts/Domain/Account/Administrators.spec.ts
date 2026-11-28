import { Administrators } from '@Contexts/Accounts/Domain/Account/Administrators';

describe('Administrators', () => {
  it('names the emails of the list, whatever their case and spacing, and no other', () => {
    const administrators = new Administrators(' Root@Example.com, ops@example.com ,');

    expect(administrators.includes('root@example.com')).toBe(true);
    expect(administrators.includes('OPS@example.com')).toBe(true);
    expect(administrators.includes('alice@example.com')).toBe(false);
  });

  it('names nobody when the list is empty', () => {
    expect(new Administrators('').includes('root@example.com')).toBe(false);
  });
});
