import { SETTING_FAMILIES, SettingFamily } from '@SharedKernel/Domain/ListingSettings';

import { SettingCatalogue, SettingVerdict } from '@Contexts/Listings/Domain/SettingProposal/SettingCatalogue';
import { settingKeyOf } from '@Contexts/Listings/Domain/SettingProposal/SettingWording';
import { SettingProposal } from '@Contexts/Listings/Domain/SettingProposal/SettingProposal';
import { ISettingProposalRepository } from '@Contexts/Listings/Domain/SettingProposal/Ports/ISettingProposalRepository';
import { SETTING_LABELS, SettingLanguage } from '@Contexts/Listings/Application/SettingLabels';

/** A setting as the list gives it: its name, its family and its labels in French and in English. */
export interface ListedSetting {
  name: string;
  family: SettingFamily;
  labels: Record<SettingLanguage, string>;
}

/**
 * The list of settings as it stands (ADR 124): the shared list of ADR 122, family by family, then the settings administrators
 * accepted, in the order they were proposed.
 */
export async function listedSettings(proposals: ISettingProposalRepository): Promise<ListedSetting[]> {
  return listedFrom(await proposals.findDecided());
}

function listedFrom(decided: SettingProposal[]): ListedSetting[] {
  const shared: ListedSetting[] = (Object.keys(SETTING_FAMILIES) as SettingFamily[]).flatMap(family =>
    SETTING_FAMILIES[family].map(name => ({
      name,
      family,
      labels: { fr: SETTING_LABELS.fr.settings[name], en: SETTING_LABELS.en.settings[name] },
    })),
  );
  const accepted: ListedSetting[] = [];
  for (const proposal of decided) {
    const decision = proposal.decision;
    if (decision?.outcome === 'accepted') {
      accepted.push({ name: decision.name, family: decision.family, labels: decision.labels });
    }
  }
  return [...shared, ...accepted];
}

/**
 * The catalogue the domain decides by: every name of the list, and what every wording reads as — the name and the labels of each
 * setting of the list, the words of each decided proposal.
 */
export async function settingCatalogueOf(proposals: ISettingProposalRepository): Promise<SettingCatalogue> {
  const decided = await proposals.findDecided();
  const listed = listedFrom(decided);
  const verdicts = new Map<string, SettingVerdict>();
  for (const setting of listed) {
    for (const words of [setting.name, setting.labels.fr, setting.labels.en]) {
      const key = settingKeyOf(words);
      if (!verdicts.has(key)) verdicts.set(key, { listed: setting.name });
    }
  }
  for (const proposal of decided) {
    const decision = proposal.decision;
    if (!decision || verdicts.has(proposal.key)) continue;
    verdicts.set(
      proposal.key,
      decision.outcome === 'refused' ? { refused: true } : { listed: proposal.setting as string },
    );
  }
  return new SettingCatalogue(new Set(listed.map(each => each.name)), verdicts);
}
