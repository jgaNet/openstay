import { CommandEvent } from '@Architecture/Domain';

/** Asks for an experience to be placed on the map, with its address, its city, its country and the time zone of its place. */
export class LocateExperienceCommandEvent extends CommandEvent<{
  experienceId: string;
  latitude: number;
  longitude: number;
  address: string;
  city: string;
  country: string;
  timeZone: string;
}> {}
