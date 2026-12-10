import { CommandEvent } from '@Architecture/Domain';

/** The signed-in traveller describes themself on their passport (ADR 145). Every value is the passport's to check. */
export class DescribePassportCommandEvent extends CommandEvent<{
  firstName: string;
  lastName: string;
  presentation: string;
  languages: string[];
  city: string;
}> {}
