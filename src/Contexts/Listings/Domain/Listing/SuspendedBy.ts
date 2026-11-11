/**
 * Who suspended a listing: its host, or moderation, once an upheld report closed it. A listing that is not suspended has
 * none; the suspension is the one the listing holds, so a host's suspension of a listing moderation suspended is refused.
 */
export enum SuspendedBy {
  HOST = 'host',
  MODERATION = 'moderation',
}
