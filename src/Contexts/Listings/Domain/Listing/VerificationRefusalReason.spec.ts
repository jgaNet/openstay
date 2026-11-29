import { VerificationRefusalReason } from './VerificationRefusalReason';

describe('VerificationRefusalReason (feature 106)', () => {
  it('keeps a reason of 1 to 500 characters and refuses the rest', () => {
    expect(VerificationRefusalReason.create('x').isSuccess()).toBe(true);
    expect(VerificationRefusalReason.create('x'.repeat(500)).isSuccess()).toBe(true);
    expect(VerificationRefusalReason.create('').error?.type).toBe('InvalidVerificationRefusalReason');
    expect(VerificationRefusalReason.create('x'.repeat(501)).isFailure()).toBe(true);
    expect(VerificationRefusalReason.create(42).isFailure()).toBe(true);
  });
});
