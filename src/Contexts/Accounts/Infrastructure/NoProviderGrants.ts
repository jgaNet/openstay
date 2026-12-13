import { IProviderGrants } from '@Contexts/Accounts/Application/Ports/IProviderGrants';

/** No provider to ask (none is configured): revoking is Port Ouvert's fact alone, which refuses the client on every call (ADR 104). */
export class NoProviderGrants implements IProviderGrants {
  async revoke(): Promise<void> {}
}
