import { recoveryCodeHash } from '@Contexts/Accounts/Domain/Account/TwoFactor';

import { storedRecoveryCodes } from './PostgresAccounts';

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP';

describe('PostgresAccounts: recovery codes read from a row', () => {
  it('hashes the codes a row written before they were hashed kept in clear', () => {
    expect(storedRecoveryCodes(SECRET, JSON.stringify(['AAAAAAAAAA', 'BBBBBBBBBB']))).toEqual([
      recoveryCodeHash(SECRET, 'AAAAAAAAAA'),
      recoveryCodeHash(SECRET, 'BBBBBBBBBB'),
    ]);
  });

  it('keeps hashes as they are', () => {
    const hash = recoveryCodeHash(SECRET, 'AAAAAAAAAA');
    expect(storedRecoveryCodes(SECRET, JSON.stringify([hash]))).toEqual([hash]);
    expect(storedRecoveryCodes(SECRET, null)).toEqual([]);
  });
});
