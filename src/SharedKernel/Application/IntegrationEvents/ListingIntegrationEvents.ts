import { IntegrationEvent } from '@Architecture/Domain/EventTypes';

/**
 * An administrator decided on a setting a host proposed for a listing (ADR 124), told once per listing that proposed it: Notifications
 * owes the host a notice of it. `id` is the decision's for that listing, the same on every delivery; `outcome` is `accepted` (the
 * setting joined the list as `setting`, labelled `labels`), `merged` (the listing has `setting`, a setting of the list, labelled
 * `labels`) or `refused` (with `reason`, which the host reads).
 */
export interface SettingProposalDecidedPayload {
  id: string;
  listingId: string;
  hostId: string;
  title: string;
  wording: string;
  outcome: 'accepted' | 'merged' | 'refused';
  setting: string | null;
  labels: { fr: string; en: string } | null;
  reason: string | null;
}

export class SettingProposalDecidedIntegrationEvent extends IntegrationEvent<SettingProposalDecidedPayload> {}

/**
 * An administrator reinstated a listing that moderation suspended (ADR 154): its host is told, with the administrator's note.
 * `listingId` is the listing, the thing it announces, `hostId` its host, `title` its title as the host wrote it, `note` the
 * administrator's and `at` when it was decided, in ISO 8601. A consumer must tolerate the same fact twice.
 */
export interface ListingReinstatedPayload {
  listingId: string;
  hostId: string;
  title: string;
  note: string;
  at: string;
}

export class ListingReinstatedIntegrationEvent extends IntegrationEvent<ListingReinstatedPayload> {}
