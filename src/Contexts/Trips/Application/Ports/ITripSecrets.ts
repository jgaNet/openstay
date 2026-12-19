/** Draws the secrets of a trip's links: its invitation and each member's calendar link. Random, so behind a port (DOMAIN-NON-DETERMINISM). */
export interface ITripSecrets {
  generate(): string;
}
