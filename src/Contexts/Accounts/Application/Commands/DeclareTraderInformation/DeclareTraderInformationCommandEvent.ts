import { CommandEvent } from '@Architecture/Domain';

/** The signed-in host declares its trader information, so it is a professional host (request 78). */
export class DeclareTraderInformationCommandEvent extends CommandEvent<{
  legalName: string;
  registrationNumber: string;
  address: string;
  /** The consumer mediator the host adheres to (terms, article 6.9); left out or null, none. */
  mediator?: { name: string; website: string } | null;
}> {}
