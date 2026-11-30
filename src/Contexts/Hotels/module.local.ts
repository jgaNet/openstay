import { Module } from '@Architecture/Application';

/**
 * Hotels, declared before its first feature (ADR 109): an establishment of an organisation, its room types, and the units of
 * each type — ordinary listings kept out of the search on their own, which Hotels allots to a stay's dates. The module is empty
 * until the storm that gives it its first commands and queries; it is registered so that the context exists in the tree the
 * conventions check holds to the map.
 */
export function hotelsWiring() {
  const module = new Module({ name: 'Hotels' });

  return { module };
}
