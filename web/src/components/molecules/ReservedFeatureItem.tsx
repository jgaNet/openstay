import type { ComponentChildren } from 'preact';

import { fill, S, words } from '@web/lib/akoste';

export type ReservedFeature = {
  description: string;
  until: string;
  beneficiaries?: { kind: 'account' | 'organisation' | string; id: string }[];
};

/** One reserved feature (the site's features.js): what it does, the day it opens to everyone, and what the page adds. */
export function ReservedFeatureItem({ feature, children }: { feature: ReservedFeature; children?: ComponentChildren }) {
  const T = words();
  return (
    <li class="auth-card feature-item">
      <h3>{feature.description}</h3>
      <p>{fill(T.opensOn, { date: S().day(String(feature.until).slice(0, 10), T.locale) })}</p>
      {children}
    </li>
  );
}
