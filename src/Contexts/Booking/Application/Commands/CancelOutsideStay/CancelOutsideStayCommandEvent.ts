import { CommandEvent } from '@Architecture/Domain';

/** Asks for a stay taken elsewhere that the host recorded by hand to be cancelled, its nights freed (the outside-stays storm). */
export class CancelOutsideStayCommandEvent extends CommandEvent<{ id: string }> {}
