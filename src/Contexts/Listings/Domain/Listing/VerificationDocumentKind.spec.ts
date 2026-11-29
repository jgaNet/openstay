import { VerificationDocumentKind } from './VerificationDocumentKind';

describe('VerificationDocumentKind (feature 106)', () => {
  it('is identity or home, and nothing else', () => {
    expect(VerificationDocumentKind.create('identity').data?.name).toBe('identity');
    expect(VerificationDocumentKind.create('home').data?.name).toBe('home');
    expect(VerificationDocumentKind.create('passport').error?.type).toBe('InvalidVerificationDocumentKind');
    expect(VerificationDocumentKind.create('Identity').isFailure()).toBe(true);
    expect(VerificationDocumentKind.create(undefined).isFailure()).toBe(true);
  });

  it('is equal to the same kind', () => {
    const kind = (name: string) => VerificationDocumentKind.create(name).data as VerificationDocumentKind;
    expect(kind('home').equals(kind('home'))).toBe(true);
    expect(kind('home').equals(kind('identity'))).toBe(false);
  });
});
