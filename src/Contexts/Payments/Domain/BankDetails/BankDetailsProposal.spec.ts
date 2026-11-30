import { IResult } from '@Architecture/Domain';

import { BankDetailsProposal, PROPOSAL_TTL_MS } from './BankDetailsProposal';
import { digestOfBankDetailsProposal } from './BankDetailsProposalDigest';

const DE = 'DE89370400440532013000';
const T0 = new Date('2027-01-01T10:00:00.000Z');
const later = (ms: number) => new Date(T0.getTime() + ms);
const ok = <T>(result: IResult<T>): T => {
  if (result.isFailure()) throw result.error;
  return result.data;
};

describe('A proposal of bank details (ADR 100)', () => {
  it('keeps the IBAN and the holder as the details would, expires thirty minutes after, and records BankDetailsProposed', () => {
    const proposal = ok(
      BankDetailsProposal.propose({ hostId: 'h-1', iban: 'de89 3704 0044 0532 0130 00', holder: 'Ana' }, T0),
    );
    const snapshot = proposal.toSnapshot();
    expect(snapshot).toMatchObject({
      hostId: 'h-1',
      iban: DE,
      holder: 'Ana',
      proposedAt: T0.toISOString(),
      expiresAt: later(PROPOSAL_TTL_MS).toISOString(),
      appliedAt: null,
    });
    expect(proposal.pullDomainEvents().map(event => event.constructor.name)).toEqual(['BankDetailsProposedEvent']);
    expect(proposal.statusAt(T0)).toBe('proposed');
    expect(proposal.statusAt(later(PROPOSAL_TTL_MS))).toBe('expired');
  });

  it('refuses what the details would refuse, before anything is kept', () => {
    const badIban = BankDetailsProposal.propose({ hostId: 'h-1', iban: 'GB82WEST12345698765433', holder: 'Ana' }, T0);
    expect(badIban.isFailure() && badIban.error.type).toBe('InvalidIban');
    const badHolder = BankDetailsProposal.propose({ hostId: 'h-1', iban: DE, holder: '   ' }, T0);
    expect(badHolder.isFailure() && badHolder.error.type).toBe('InvalidHolder');
  });

  it('is applied once, within its time', () => {
    const proposal = ok(BankDetailsProposal.propose({ hostId: 'h-1', iban: DE, holder: 'Ana' }, T0));
    expect(proposal.markApplied(later(60_000)).isSuccess()).toBe(true);
    expect(proposal.statusAt(later(PROPOSAL_TTL_MS * 2))).toBe('applied');
    const twice = proposal.markApplied(later(120_000));
    expect(twice.isFailure() && twice.error.type).toBe('BankDetailsProposalAlreadyApplied');

    const late = ok(BankDetailsProposal.propose({ hostId: 'h-1', iban: DE, holder: 'Ana' }, T0));
    const expired = late.markApplied(later(PROPOSAL_TTL_MS));
    expect(expired.isFailure() && expired.error.type).toBe('BankDetailsProposalExpired');
  });

  it('has a digest of its content, another for another IBAN, holder, host or proposal', () => {
    const content = { proposalId: 'p-1', hostId: 'h-1', iban: DE, holder: 'Ana' };
    const digest = digestOfBankDetailsProposal(content);
    expect(digest).toMatch(/^[0-9a-f]{64}$/);
    expect(digestOfBankDetailsProposal({ ...content })).toBe(digest);
    expect(digestOfBankDetailsProposal({ ...content, iban: 'GB82WEST12345698765432' })).not.toBe(digest);
    expect(digestOfBankDetailsProposal({ ...content, holder: 'Ana B' })).not.toBe(digest);
    expect(digestOfBankDetailsProposal({ ...content, hostId: 'h-2' })).not.toBe(digest);
    expect(digestOfBankDetailsProposal({ ...content, proposalId: 'p-2' })).not.toBe(digest);
  });
});
