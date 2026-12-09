import { IAccountQueries } from '@Contexts/Accounts/Domain/Account/Ports/IAccountQueries';
import { IExampleHosts } from '@Contexts/Hotels/Application/Ports/IExampleHosts';

/**
 * Answers Hotels' ExampleHosts from Accounts' read model (ADR 136): a host an administrator marked as a demo account is an example,
 * every listing of it booked by nobody. Accounts owns the mark; this adapter only reads it.
 */
export class AccountsExampleHosts implements IExampleHosts {
  constructor(private readonly accounts: IAccountQueries) {}

  async exampleAmong(hostIds: string[]): Promise<Set<string>> {
    const unique = [...new Set(hostIds)];
    const marks = await Promise.all(unique.map(async id => [id, await this.accounts.isDemo(id)] as const));
    return new Set(marks.filter(([, demo]) => demo).map(([id]) => id));
  }
}
