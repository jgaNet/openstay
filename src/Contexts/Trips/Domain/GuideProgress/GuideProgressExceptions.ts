import { Exception } from '@Architecture/Domain';

/** A step is named by one of the ids its guide gives its steps (get_trip_visit_guide). */
export class UnknownGuideStep extends Exception {
  constructor(stepId: string) {
    super({
      service: 'Trips',
      type: 'UnknownGuideStep',
      message: `The guide has no step ${stepId}: name one of its steps by its id`,
      context: { stepId },
    });
  }
}
