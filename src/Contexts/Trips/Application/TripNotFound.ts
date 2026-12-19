import { NotFoundException } from '@Architecture/Domain';

/** A trip that is not there, or was deleted. */
export const tripNotFound = () => new NotFoundException('Trips', 'Trip not found');
