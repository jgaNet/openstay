import { FastifyApplication } from '@Bootstrap/Fastify/FastifyApplication';
import { createApplication } from '@Bootstrap/Fastify/createApplication';

/**
 * Bank details set on an approval, over HTTP (ADR 100): the host proposes the details, Payments keeps the proposal it validated and
 * answers it in clear with the digest an approval binds to; an application asked for with the approval waits for the person;
 * granting runs it (ADR 119), sets the details from the stored proposal, spends both, and the approval reads executed with the
 * details set; another proposal's approval is a mismatch; from the web, applying needs none but takes the account's current password
 * instead (ADR 156). The host Accounts made is the one Payments lets propose (Hosts).
 */
const GB = 'GB82WEST12345698765432';
const DE = 'DE89370400440532013000';

let app: FastifyApplication;
let api: string;
beforeAll(async () => {
  app = await createApplication();
  await app.start(0);
  api = `${app.address}/${app.apiPrefix}`;
});
afterAll(() => app.stop());

const request = (method: string, path: string, body?: unknown, token?: string) =>
  fetch(`${api}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

type Settled = { status: string; error?: string; result?: Record<string, unknown> };
async function settled(operationId: string, token?: string): Promise<Settled> {
  for (let attempt = 0; attempt < 400; attempt++) {
    const record = (await (
      await fetch(`${api}/operations/${operationId}`, { headers: token ? { authorization: `Bearer ${token}` } : {} })
    ).json()) as Settled;
    if (record.status && record.status !== 'PENDING' && record.status !== 'SENT') return record;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('The operation never ended');
}
async function command(method: string, path: string, body: unknown, token: string): Promise<Settled> {
  const accepted = await request(method, path, body, token);
  expect(accepted.status).toBe(202);
  return settled(((await accepted.json()) as { operationId: string }).operationId, token);
}
async function account(email: string, roles: string[]): Promise<string> {
  const accepted = await request('POST', '/accounts', { email, password: 'a-long-password', roles });
  await settled(((await accepted.json()) as { operationId: string }).operationId);
  const login = await request('POST', '/accounts/login', { email, password: 'a-long-password' });
  return ((await login.json()) as { token: string }).token;
}

type Proposal = {
  id: string;
  iban: string;
  holder: string;
  current: { iban: string; holder: string } | null;
  status: string;
  expiresAt: string;
  digest: string;
};
const propose = (token: string, iban: string, holder: string) =>
  command('POST', '/hosts/me/bank-details/proposals', { iban, holder }, token);
const readProposal = async (token: string, id: string) => {
  const response = await request('GET', `/hosts/me/bank-details/proposals/${id}`, undefined, token);
  return { status: response.status, body: (await response.json()) as Proposal };
};
/** Applies with the approval when one is given, else with the account's password (ADR 156). */
const apply = (token: string, id: string, approvalId?: string, password = 'a-long-password') =>
  command('POST', `/hosts/me/bank-details/proposals/${id}/apply`, approvalId ? { approvalId } : { password }, token);
const details = async (token: string) => (await request('GET', '/hosts/me/bank-details', undefined, token)).json();

const soon = () => new Date(Date.now() + 30 * 60_000).toISOString();
async function approvalFor(token: string, proposalId: string, digest: string): Promise<string> {
  const asked = await request(
    'POST',
    '/accounts/me/approvals',
    { operation: 'ApplyBankDetailsProposal', intentionId: proposalId, digest, expiresAt: soon() },
    token,
  );
  expect(asked.status).toBe(201);
  return ((await asked.json()) as { id: string }).id;
}
const grant = (token: string, approvalId: string) =>
  command('POST', `/accounts/me/approvals/${approvalId}/grant`, undefined, token);
type Approval = { id: string; status: string; result: unknown; error: { name: string; status: number } | null };
const approvalsOf = async (token: string): Promise<Approval[]> =>
  (await (await request('GET', '/accounts/me/approvals', undefined, token)).json()) as Approval[];

describe('Accounts → Payments (Approvals, Hosts: bank details from a stored proposal)', () => {
  it('keeps the proposal the host Accounts made, answers it in clear, and sets the details from it when the person grants the approval', async () => {
    const host = await account('bank-approval-host-1@example.com', ['host']);
    const proposed = await propose(host, 'de89 3704 0044 0532 0130 00', 'Ana');
    expect(proposed.status).toBe('SUCCESS');
    const proposalId = proposed.result!.id as string;

    const before = await readProposal(host, proposalId);
    expect(before.status).toBe(200);
    expect(before.body).toMatchObject({ id: proposalId, iban: DE, holder: 'Ana', current: null, status: 'proposed' });
    expect(before.body.digest).toMatch(/^[0-9a-f]{64}$/);
    expect(new Date(before.body.expiresAt).getTime() - Date.now()).toBeGreaterThan(25 * 60_000);
    // Nothing is set by a proposal.
    expect((await request('GET', '/hosts/me/bank-details', undefined, host)).status).toBe(404);

    const approvalId = await approvalFor(host, proposalId, before.body.digest);
    expect(await apply(host, proposalId, approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalNotGranted' });
    expect((await grant(host, approvalId)).status).toBe('SUCCESS');

    // Granting applies the proposal, as the host: the approval reads executed, its result the details set.
    expect(await details(host)).toMatchObject({ iban: DE, holder: 'Ana' });
    expect((await approvalsOf(host)).find(view => view.id === approvalId)).toMatchObject({
      status: 'executed',
      result: { iban: DE, holder: 'Ana' },
    });
    expect(await apply(host, proposalId, approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalAlreadyUsed' });
    expect((await readProposal(host, proposalId)).body).toMatchObject({
      status: 'applied',
      current: { iban: DE, holder: 'Ana' },
    });

    // Applied once: a second time is refused by name, approval or not.
    expect(await apply(host, proposalId)).toMatchObject({
      status: 'ERROR',
      error: 'BankDetailsProposalAlreadyApplied',
    });
  });

  it('refuses at the proposal what the details would refuse, binds an approval to one proposal, and asks none from the web', async () => {
    const host = await account('bank-approval-host-2@example.com', ['host']);
    const other = await account('bank-approval-host-3@example.com', ['host']);
    const traveller = await account('bank-approval-traveller@example.com', ['traveller']);

    expect(await propose(host, 'GB82WEST12345698765433', 'Ana')).toMatchObject({
      status: 'ERROR',
      error: 'InvalidIban',
    });
    expect(await propose(host, GB, '   ')).toMatchObject({ status: 'ERROR', error: 'InvalidHolder' });
    expect(await propose(traveller, GB, 'Ana')).toMatchObject({ status: 'ERROR', error: 'NotAHost' });

    const first = (await propose(host, GB, 'Ana')).result!.id as string;
    const second = (await propose(host, DE, 'Ana B')).result!.id as string;
    // Another host reads nothing of it, and applies nothing of it.
    expect((await readProposal(other, first)).status).toBe(404);
    expect(await apply(other, first)).toMatchObject({ status: 'ERROR', error: 'NotFound' });

    // An approval of the first proposal does not apply the second; granted, it applies its own.
    const approvalId = await approvalFor(host, first, (await readProposal(host, first)).body.digest);
    expect(await apply(host, second, approvalId)).toMatchObject({ status: 'ERROR', error: 'ApprovalMismatch' });
    expect((await approvalsOf(host)).find(view => view.id === approvalId)).toMatchObject({ status: 'pending' });
    await grant(host, approvalId);
    expect(await details(host)).toMatchObject({ iban: GB, holder: 'Ana' });

    // From the web, under the person's own session, applying needs no approval but the account's current password (ADR 156); a body
    // of the wrong shape, or with neither, is a 400.
    expect(
      (await request('POST', `/hosts/me/bank-details/proposals/${second}/apply`, { approvalId: 3 }, host)).status,
    ).toBe(400);
    expect((await request('POST', `/hosts/me/bank-details/proposals/${second}/apply`, undefined, host)).status).toBe(
      400,
    );
    expect((await request('POST', `/hosts/me/bank-details/proposals/${second}/apply`, {}, host)).status).toBe(400);
    expect(
      (await request('POST', `/hosts/me/bank-details/proposals/${second}/apply`, { password: 7 }, host)).status,
    ).toBe(400);
    expect(await apply(host, second, undefined, 'not-the-password')).toMatchObject({
      status: 'ERROR',
      error: 'WrongPassword',
    });
    expect(await details(host)).toMatchObject({ iban: GB, holder: 'Ana' });
    expect((await apply(host, second)).status).toBe('SUCCESS');
    expect(await details(host)).toMatchObject({ iban: DE, holder: 'Ana B' });
    expect((await readProposal(host, second)).body.current).toMatchObject({ iban: DE, holder: 'Ana B' });
  });
});
