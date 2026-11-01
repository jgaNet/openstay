import { CommandEvent } from '@Architecture/Domain';

/** The traveller who made a confirmed booking moves it to other dates: the new check-in and check-out days, as YYYY-MM-DD. */
export class ChangeBookingDatesCommandEvent extends CommandEvent<{ id: string; checkIn: string; checkOut: string }> {}
