import { HostPageOwner } from '@Contexts/Listings/Domain/HostPage/HostPage';
import { HostPageRead } from '@Contexts/Listings/Domain/HostPage/HostPageReadModels';

/** The pages as read models, for the screens. Never an aggregate. */
export interface IHostPageQueries {
  /**
   * The page with this name, with the listings it may show (the owner's own, and the ones picked, whoever's they are now), the most
   * recently created first; null when no page has the name. A name is matched exactly.
   */
  findByName(name: string): Promise<HostPageRead | null>;
  /** The pages of these owners, each with the listings it may show, in the order the owners are given; an owner with none is left out. */
  findByOwners(owners: HostPageOwner[]): Promise<HostPageRead[]>;
}
