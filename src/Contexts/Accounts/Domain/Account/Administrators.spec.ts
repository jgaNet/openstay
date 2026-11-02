import { Administrators } from '@Contexts/Accounts/Domain/Account/Administrators';

describe('the administrators ADMIN_EMAILS names', () => {
  it('are the emails of the list, compared without case and without the spaces around them', () => {
    const admins = Administrators.fromList(' Ops@OpenStay.test , finance@openstay.test ');
    expect(admins.includes('ops@openstay.test')).toBe(true);
    expect(admins.includes('FINANCE@openstay.test')).toBe(true);
  });

  it('are none when the list is absent or empty', () => {
    expect(Administrators.fromList(undefined).includes('ops@openstay.test')).toBe(false);
    expect(Administrators.fromList('').includes('ops@openstay.test')).toBe(false);
  });

  it('do not include an email the list does not name', () => {
    expect(Administrators.fromList('ops@openstay.test').includes('guest@openstay.test')).toBe(false);
  });
});
