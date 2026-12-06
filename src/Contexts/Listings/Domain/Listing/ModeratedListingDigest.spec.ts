import { digestOfReinstatement, digestOfVerificationRequest } from './ModeratedListingDigest';

describe('the digests an administrator’s approval binds (ADR 117)', () => {
  const request = {
    id: 'listing-1',
    verificationRequestedAt: '2026-12-06T10:00:00.000Z',
    documentIds: ['doc-a', 'doc-b'],
  };

  it('binds a verification request to its time and documents, in any order and any spelling of the time', () => {
    const digest = digestOfVerificationRequest(request);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digestOfVerificationRequest({ ...request, documentIds: ['doc-b', 'doc-a'] })).toBe(digest);
    expect(digestOfVerificationRequest({ ...request, verificationRequestedAt: new Date('2026-12-06T10:00:00Z') })).toBe(
      digest,
    );
  });

  it('is another digest once a document is sent or the request decided', () => {
    const digest = digestOfVerificationRequest(request);
    expect(digestOfVerificationRequest({ ...request, documentIds: ['doc-a', 'doc-c'] })).not.toBe(digest);
    expect(digestOfVerificationRequest({ ...request, verificationRequestedAt: null })).not.toBe(digest);
    expect(digestOfVerificationRequest({ ...request, id: 'listing-2' })).not.toBe(digest);
  });

  it('binds a reinstatement to the listing’s status, and never equals a verification’s', () => {
    const suspended = digestOfReinstatement({ id: 'listing-1', status: 'suspended' });
    expect(digestOfReinstatement({ id: 'listing-1', status: 'published' })).not.toBe(suspended);
    expect(digestOfVerificationRequest({ id: 'listing-1', verificationRequestedAt: null, documentIds: [] })).not.toBe(
      suspended,
    );
  });
});
