import { Audience } from '@Contexts/Messaging/Domain/Broadcast/Audience';
import { IAccountDirectory } from '@Contexts/Messaging/Application/Ports/IAccountDirectory';
import { IHostAccounts } from '@Contexts/Messaging/Application/Ports/IHostAccounts';
import { ITravellerAccounts } from '@Contexts/Messaging/Application/Ports/ITravellerAccounts';

/** The ports an audience is read through (ADR 133). */
export interface TeamAudiencePorts {
  accounts: IAccountDirectory;
  hosts: IHostAccounts;
  travellers: ITravellerAccounts;
}

/**
 * The accounts an audience holds now (ADR 133): the chosen accounts that are open; or every open account of a group — every host, every
 * traveller, everyone — that is no demonstration account and not the administrator who writes. Each once.
 */
export async function recipientsOf(audience: Audience, ports: TeamAudiencePorts, writer: string): Promise<string[]> {
  if (audience.kind === 'accounts') return ports.accounts.openAmong(audience.accountIds);
  const everyone = (await ports.accounts.everyone()).filter(id => id !== writer);
  if (audience.kind === 'everyone') return everyone;
  const open = new Set(everyone);
  const members = audience.kind === 'hosts' ? await ports.hosts.hostIds() : await ports.travellers.travellerIds();
  return [...new Set(members)].filter(id => open.has(id));
}
