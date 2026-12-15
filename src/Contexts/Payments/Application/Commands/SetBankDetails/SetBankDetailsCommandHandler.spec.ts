import { ExecutionContext } from '@Architecture/Application';
import { Result } from '@Architecture/Domain';
import { Role } from '@SharedKernel/Domain';

import { BankDetails } from '@Contexts/Payments/Domain/BankDetails/BankDetails';
import { BankDetailsProposal } from '@Contexts/Payments/Domain/BankDetails/BankDetailsProposal';
import { ApplyBankDetailsProposalCommandEvent } from '@Contexts/Payments/Application/Commands/ApplyBankDetailsProposal/ApplyBankDetailsProposalCommandEvent';
import { ApplyBankDetailsProposalCommandHandler } from '@Contexts/Payments/Application/Commands/ApplyBankDetailsProposal/ApplyBankDetailsProposalCommandHandler';

import { SetBankDetailsCommandEvent } from './SetBankDetailsCommandEvent';
import { SetBankDetailsCommandHandler } from './SetBankDetailsCommandHandler';

const NOW = new Date('2027-03-01T10:00:00.000Z');
const GB = 'GB82WEST12345698765432';
const PASSWORD = 'the-right-password';

const context = (id: string) =>
  ({
    auth: { subjectId: id, role: Role.USER },
    afterCommit: () => undefined,
    eventBus: { publish: () => undefined },
  }) as unknown as ExecutionContext;

function ports() {
  const saved: BankDetails[] = [];
  const asked: { accountId: string; password: unknown }[] = [];
  return {
    saved,
    asked,
    bankDetails: {
      findByHost: async () => null,
      save: async (details: BankDetails) => (saved.push(details), Result.ok()),
    } as never,
    hosts: { isHost: async () => true },
    passwords: {
      confirms: async (accountId: string, password: unknown) => (
        asked.push({ accountId, password }),
        password === PASSWORD
      ),
    },
  };
}

describe('SetBankDetailsCommandHandler: the current password (ADR 156)', () => {
  it('sets the details with the host’s password, and records the change of IBAN with its last four characters', async () => {
    const { saved, asked, bankDetails, hosts, passwords } = ports();
    const handler = new SetBankDetailsCommandHandler(bankDetails, hosts, () => NOW, passwords);
    const result = await handler.execute(
      SetBankDetailsCommandEvent.set({ iban: GB, holder: 'Ana', password: PASSWORD }),
      context('host-1'),
    );

    expect(result.isSuccess()).toBe(true);
    expect(asked).toEqual([{ accountId: 'host-1', password: PASSWORD }]);
    expect(saved[0].pullDomainEvents().map(event => event.payload)).toEqual([
      expect.objectContaining({ hostId: 'host-1', ibanChanged: true, ibanEnding: '5432', at: NOW.toISOString() }),
    ]);
  });

  it('refuses WrongPassword for another password, or none, and sets nothing', async () => {
    const { saved, bankDetails, hosts, passwords } = ports();
    const handler = new SetBankDetailsCommandHandler(bankDetails, hosts, () => NOW, passwords);
    for (const password of ['not-it', '', undefined]) {
      const result = await handler.execute(
        SetBankDetailsCommandEvent.set({ iban: GB, holder: 'Ana', password: password as string }),
        context('host-1'),
      );
      expect(result.isFailure() && result.error.type).toBe('WrongPassword');
    }
    expect(saved).toEqual([]);
  });
});

describe('ApplyBankDetailsProposalCommandHandler: the password without an approval (ADR 156)', () => {
  function proposal(): BankDetailsProposal {
    const made = BankDetailsProposal.propose({ hostId: 'host-1', iban: GB, holder: 'Ana' }, NOW);
    if (made.isFailure()) throw new Error('a proposal');
    return made.data;
  }

  function handler(made: BankDetailsProposal) {
    const { saved, asked, bankDetails, hosts, passwords } = ports();
    const proposals = { findById: async () => made, save: async () => Result.ok() } as never;
    const approvals = {} as never;
    const instance = new ApplyBankDetailsProposalCommandHandler(
      proposals,
      bankDetails,
      hosts,
      approvals,
      () => NOW,
      passwords,
    );
    return { instance, saved, asked };
  }

  it('applies with the password, and refuses WrongPassword without it', async () => {
    const made = proposal();
    const { instance, saved } = handler(made);
    const id = made._id.value;

    const without = await instance.execute(
      ApplyBankDetailsProposalCommandEvent.set({ proposalId: id }),
      context('host-1'),
    );
    expect(without.isFailure() && without.error.type).toBe('WrongPassword');
    const wrong = await instance.execute(
      ApplyBankDetailsProposalCommandEvent.set({ proposalId: id, password: 'not-it' }),
      context('host-1'),
    );
    expect(wrong.isFailure() && wrong.error.type).toBe('WrongPassword');
    expect(saved).toEqual([]);

    const right = await instance.execute(
      ApplyBankDetailsProposalCommandEvent.set({ proposalId: id, password: PASSWORD }),
      context('host-1'),
    );
    expect(right.isSuccess()).toBe(true);
    expect(saved).toHaveLength(1);
  });

  it('asks no password when an approval was given: the approval, used before, proved the person', async () => {
    const made = proposal();
    const { instance, saved, asked } = handler(made);
    const result = await instance.execute(
      ApplyBankDetailsProposalCommandEvent.set({ proposalId: made._id.value, approvalId: 'approval-1' }),
      context('host-1'),
    );
    expect(result.isSuccess()).toBe(true);
    expect(asked).toEqual([]);
    expect(saved).toHaveLength(1);
  });
});
