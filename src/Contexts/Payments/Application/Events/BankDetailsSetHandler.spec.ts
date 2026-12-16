import { ExecutionContext } from '@Architecture/Application';

import { BankDetailsSetEvent } from '@Contexts/Payments/Domain/BankDetails/BankDetailsEvents';

import { BankDetailsSetHandler } from './BankDetailsSetHandler';

/** A context without a unit of work: what the handler publishes goes to the bus once the use case succeeded, run here at once. */
function context() {
  const published: { name: string; payload: unknown }[] = [];
  const ctx = {
    auth: {},
    eventBus: { publish: (event: { name: string; payload: unknown }) => published.push(event) },
    afterCommit: (work: () => void) => work(),
  } as unknown as ExecutionContext;
  return { ctx, published };
}

const set = (ibanChanged: boolean) =>
  BankDetailsSetEvent.set({
    bankDetailsId: 'details-1',
    hostId: 'host-1',
    ibanChanged,
    changeId: 'change-1',
    ibanEnding: '5432',
    at: '2027-03-01T10:00:00.000Z',
  });

describe('BankDetailsSetHandler (ADR 156)', () => {
  it('tells, in Payments’ words, that the host’s IBAN changed', async () => {
    const { ctx, published } = context();
    expect((await new BankDetailsSetHandler().execute(set(true), ctx)).isSuccess()).toBe(true);
    expect(published.map(event => [event.name, event.payload])).toEqual([
      [
        'BankDetailsChangedIntegrationEvent',
        { changeId: 'change-1', hostId: 'host-1', ibanEnding: '5432', changedAt: '2027-03-01T10:00:00.000Z' },
      ],
    ]);
  });

  it('says nothing when only the holder changed', async () => {
    const { ctx, published } = context();
    await new BankDetailsSetHandler().execute(set(false), ctx);
    expect(published).toEqual([]);
  });
});
