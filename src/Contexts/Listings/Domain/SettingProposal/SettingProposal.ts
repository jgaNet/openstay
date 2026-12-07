import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';
import { SettingFamily } from '@SharedKernel/Domain/ListingSettings';

import { UnknownSetting } from '@Contexts/Listings/Domain/Listing/ListingExceptions';

import { SettingCatalogue, settingFamilyOf } from './SettingCatalogue';
import {
  SettingProposalAcceptedEvent,
  SettingProposalMergedEvent,
  SettingProposalOpenedEvent,
  SettingProposalRefusedEvent,
} from './SettingProposalEvents';
import {
  InvalidSettingLabel,
  InvalidSettingName,
  InvalidSettingRefusalReason,
  SettingAlreadyListed,
  SettingProposalAlreadyDecided,
} from './SettingProposalExceptions';
import { SettingWording } from './SettingWording';

/** What an administrator decided on a proposal, once. */
export type SettingDecision =
  | {
      outcome: 'accepted';
      name: string;
      family: SettingFamily;
      labels: { fr: string; en: string };
      by: string;
      at: Date;
    }
  | { outcome: 'merged'; into: string; by: string; at: Date }
  | { outcome: 'refused'; reason: string; by: string; at: Date };

export interface SettingProposalSnapshot {
  id: string;
  key: string;
  wording: string;
  family: string;
  openedAt: string;
  decision:
    | { outcome: 'accepted'; name: string; family: string; labels: { fr: string; en: string }; by: string; at: string }
    | { outcome: 'merged'; into: string; by: string; at: string }
    | { outcome: 'refused'; reason: string; by: string; at: string }
    | null;
  version: number;
}

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function labelOf(language: 'fr' | 'en', raw: unknown): IResult<string> {
  const label = typeof raw === 'string' ? raw.trim().replace(/\s+/g, ' ') : '';
  return label.length >= 1 && label.length <= 40
    ? Result.ok(label)
    : Result.fail(new InvalidSettingLabel(language, raw));
}

/**
 * A wording hosts proposed for a setting the list lacks, keyed by how it reads (ADR 124): one proposal for every listing that
 * proposed the same words, opened by the first, decided once by an administrator — accepted under a name, a family and two
 * labels, merged into a setting of the list, or refused with a reason. The decision then settles every listing that proposed it,
 * and holds for every later proposal of the same words.
 */
export class SettingProposal extends AggregateRoot {
  #decision: SettingDecision | null;

  private constructor(
    id: Id,
    readonly key: string,
    readonly wording: string,
    readonly family: SettingFamily,
    readonly openedAt: Date,
    decision: SettingDecision | null,
    version: number,
  ) {
    super(id, version);
    this.#decision = decision;
  }

  /** The first listing proposed these words: the proposal is opened, under the family that host gave. */
  static open(wording: SettingWording, family: SettingFamily, at: Date): SettingProposal {
    const proposal = new SettingProposal(Id.generate(), wording.key, wording.text, family, at, null, 0);
    proposal.record(
      SettingProposalOpenedEvent.set({
        proposalId: proposal._id.value,
        key: proposal.key,
        wording: proposal.wording,
        family,
      }),
    );
    return proposal;
  }

  static fromSnapshot(snapshot: SettingProposalSnapshot): SettingProposal {
    const family = settingFamilyOf(snapshot.family);
    if (family.isFailure()) throw new Error(`Setting proposal ${snapshot.id} holds an unknown family`);
    const decision = snapshot.decision;
    let decided: SettingDecision | null = null;
    if (decision?.outcome === 'accepted') {
      const accepted = settingFamilyOf(decision.family);
      if (accepted.isFailure() || !NAME.test(decision.name)) {
        throw new Error(`Setting proposal ${snapshot.id} holds an invalid acceptance`);
      }
      decided = { ...decision, family: accepted.data, at: new Date(decision.at) };
    } else if (decision?.outcome === 'merged') {
      decided = { ...decision, at: new Date(decision.at) };
    } else if (decision?.outcome === 'refused') {
      decided = { ...decision, at: new Date(decision.at) };
    } else if (decision !== null) {
      throw new Error(`Setting proposal ${snapshot.id} holds an unknown decision`);
    }
    return new SettingProposal(
      new Id(snapshot.id),
      snapshot.key,
      snapshot.wording,
      family.data,
      new Date(snapshot.openedAt),
      decided,
      snapshot.version,
    );
  }

  get id(): string {
    return this._id.value;
  }

  get decision(): SettingDecision | null {
    return this.#decision;
  }

  /** The setting a listing that proposed these words has once they are decided: none while waiting or once refused. */
  get setting(): string | null {
    if (this.#decision?.outcome === 'accepted') return this.#decision.name;
    if (this.#decision?.outcome === 'merged') return this.#decision.into;
    return null;
  }

  /**
   * An administrator accepts the proposal: it joins the list under `name`, which no setting of the list has, in `family`, labelled
   * `labels` in French and in English. Renaming is accepting under another label than the wording.
   */
  accept(
    accepted: { name: unknown; family: unknown; labels: { fr: unknown; en: unknown } },
    catalogue: SettingCatalogue,
    by: Id,
    at: Date,
  ): IResult<undefined> {
    const waiting = this.waiting();
    if (waiting.isFailure()) return waiting;
    if (
      typeof accepted.name !== 'string' ||
      accepted.name.length < 2 ||
      accepted.name.length > 40 ||
      !NAME.test(accepted.name)
    ) {
      return Result.fail(new InvalidSettingName(accepted.name));
    }
    if (catalogue.has(accepted.name)) return Result.fail(new SettingAlreadyListed(accepted.name));
    const family = settingFamilyOf(accepted.family);
    if (family.isFailure()) return family;
    const fr = labelOf('fr', accepted.labels.fr);
    if (fr.isFailure()) return fr;
    const en = labelOf('en', accepted.labels.en);
    if (en.isFailure()) return en;

    const name = accepted.name;
    this.#decision = {
      outcome: 'accepted',
      name,
      family: family.data,
      labels: { fr: fr.data, en: en.data },
      by: by.value,
      at,
    };
    this.record(
      SettingProposalAcceptedEvent.set({
        proposalId: this.id,
        key: this.key,
        wording: this.wording,
        name,
        family: family.data,
        labels: { fr: fr.data, en: en.data },
        adminId: by.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** An administrator merges the proposal into `into`, a setting of the list: every listing that proposed it has that one. */
  merge(into: unknown, catalogue: SettingCatalogue, by: Id, at: Date): IResult<undefined> {
    const waiting = this.waiting();
    if (waiting.isFailure()) return waiting;
    if (typeof into !== 'string' || !catalogue.has(into)) return Result.fail(new UnknownSetting(into));

    this.#decision = { outcome: 'merged', into, by: by.value, at };
    this.record(
      SettingProposalMergedEvent.set({
        proposalId: this.id,
        key: this.key,
        wording: this.wording,
        into,
        adminId: by.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  /** An administrator refuses the proposal and says why, in 1 to 500 characters, which the host reads. */
  refuse(reason: unknown, by: Id, at: Date): IResult<undefined> {
    const waiting = this.waiting();
    if (waiting.isFailure()) return waiting;
    if (typeof reason !== 'string' || reason.trim().length < 1 || reason.length > 500) {
      return Result.fail(new InvalidSettingRefusalReason(typeof reason === 'string' ? reason.length : null));
    }

    this.#decision = { outcome: 'refused', reason, by: by.value, at };
    this.record(
      SettingProposalRefusedEvent.set({
        proposalId: this.id,
        key: this.key,
        wording: this.wording,
        reason,
        adminId: by.value,
        at: at.toISOString(),
      }),
    );
    return Result.ok();
  }

  toSnapshot(): SettingProposalSnapshot {
    const decision = this.#decision;
    return {
      id: this.id,
      key: this.key,
      wording: this.wording,
      family: this.family,
      openedAt: this.openedAt.toISOString(),
      decision: decision === null ? null : { ...decision, at: decision.at.toISOString() },
      version: this.version,
    };
  }

  private waiting(): IResult<undefined> {
    return this.#decision ? Result.fail(new SettingProposalAlreadyDecided(this.#decision.outcome)) : Result.ok();
  }
}
