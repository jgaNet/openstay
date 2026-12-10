import { CommandEvent } from '@Architecture/Domain';

/** The signed-in traveller sets what they usually travel with (ADR 145). Every value is the passport's to check. */
export class SetTravelPreferencesCommandEvent extends CommandEvent<{
  adults: number;
  children: number;
  pet: boolean;
  settings: string[];
  currency: string | null;
}> {}
