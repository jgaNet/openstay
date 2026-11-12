import { RegistrationNumber } from './RegistrationNumber';

describe('RegistrationNumber (feature 79)', () => {
  it('keeps a number of 1 to 50 characters as the host gave it', () => {
    expect((RegistrationNumber.create('A').data as RegistrationNumber).value.number).toBe('A');
    const fifty = 'x'.repeat(50);
    expect((RegistrationNumber.create(fifty).data as RegistrationNumber).value.number).toBe(fifty);
    expect((RegistrationNumber.create(' AL 12/3 ').data as RegistrationNumber).value.number).toBe(' AL 12/3 ');
  });

  it('refuses an empty number, one of only spaces, one over 50 characters, and what is not text', () => {
    expect(RegistrationNumber.create('').isFailure()).toBe(true);
    expect(RegistrationNumber.create('   ').isFailure()).toBe(true);
    expect(RegistrationNumber.create('x'.repeat(51)).isFailure()).toBe(true);
    expect(RegistrationNumber.create(12345).isFailure()).toBe(true);
    expect(RegistrationNumber.create(null).isFailure()).toBe(true);
  });
});
