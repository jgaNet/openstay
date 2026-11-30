import { CommandEvent } from '@Architecture/Domain';

/** Asks for what an establishment says of itself to be said again: its name, description, address and reception hours (or none). */
export class DescribeEstablishmentCommandEvent extends CommandEvent<{
  establishmentId: string;
  name: string;
  description: string;
  address: string;
  receptionHours?: { from: string; to: string } | null;
}> {}
