/**
 * The application's now (DOMAIN-ONE-CLOCK): a function the wiring builds once and passes to whatever decides or records a time —
 * a handler, a job, an adapter, the bus. A test passes a fixed one.
 */
export type Clock = () => Date;
