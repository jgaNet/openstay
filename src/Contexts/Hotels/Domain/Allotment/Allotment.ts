import { AggregateRoot, Id, IResult, Result } from '@Architecture/Domain';

import { NotEnoughFreeUnits } from '@Contexts/Hotels/Domain/HotelsExceptions';
import { Nights } from '@Contexts/Hotels/Domain/Nights';

import { AllotmentSnapshot } from './DTOs';
import { RoomsAllottedEvent } from './AllotmentEvents';
import { InvalidGuests, InvalidRoomCount, StayInThePast, TooManyGuests } from './AllotmentExceptions';

/** The room type rooms are allotted from, as it stands when the traveller asks. */
export interface AllottedType {
  id: string;
  establishmentId: string;
  capacity: number;
}

/** A stay is allotted this many rooms at most. */
export const ROOMS_MAX = 10;

/**
 * An allotment (ADR 109, the hotels storm): the units Hotels names, among a type's units, for a stay — one per room, the first in the
 * type's order that are free on every night, read from their calendars when the traveller asks. It holds nothing: the traveller then
 * quotes and holds each unit through Booking as any listing, under the allotment's id, and a second traveller on the last unit is
 * refused by Booking's own rule. `guests` is the whole party: at least one per room, and no more than the rooms take together.
 * Its id is born here; only the account that asked reads it.
 */
export class Allotment extends AggregateRoot {
  readonly #s: Omit<AllotmentSnapshot, 'id' | 'version'>;

  private constructor(id: Id, version: number, s: Omit<AllotmentSnapshot, 'id' | 'version'>) {
    super(id, version);
    this.#s = { ...s, unitIds: [...s.unitIds] };
  }

  /**
   * Names `rooms` units of the type for the stay, among `free` (the type's units, in its order, that are bookable and free on every
   * night). Refused by name: a count of rooms out of 1 to ROOMS_MAX, guests fewer than the rooms or more than they take, a stay that
   * starts before `today`, and fewer free units than rooms.
   */
  static allot(input: {
    roomType: AllottedType;
    by: Id;
    rooms: unknown;
    guests: unknown;
    nights: Nights;
    free: string[];
    today: string;
    at: Date;
  }): IResult<Allotment> {
    const { rooms, guests, nights, roomType } = input;
    if (!Number.isInteger(rooms) || (rooms as number) < 1 || (rooms as number) > ROOMS_MAX) {
      return Result.fail(new InvalidRoomCount(rooms));
    }
    const count = rooms as number;
    if (!Number.isInteger(guests) || (guests as number) < count) return Result.fail(new InvalidGuests(guests, count));
    const party = guests as number;
    if (party > roomType.capacity * count) return Result.fail(new TooManyGuests(party, roomType.capacity * count));
    if (nights.from < input.today) return Result.fail(new StayInThePast(nights.from));
    if (input.free.length < count) return Result.fail(new NotEnoughFreeUnits(count, input.free.length));

    const at = input.at.toISOString();
    const allotment = new Allotment(Id.generate(), 0, {
      roomTypeId: roomType.id,
      establishmentId: roomType.establishmentId,
      accountId: input.by.value,
      unitIds: input.free.slice(0, count),
      from: nights.from,
      to: nights.to,
      guests: party,
      allottedAt: at,
    });
    allotment.record(
      RoomsAllottedEvent.set({
        allotmentId: allotment._id.value,
        roomTypeId: roomType.id,
        accountId: input.by.value,
        unitIds: allotment.unitIds,
        from: nights.from,
        to: nights.to,
        guests: party,
        at,
      }),
    );
    return Result.ok(allotment);
  }

  /** Rebuilds an allotment from storage. It records nothing; corrupted data is a programming error. */
  static fromSnapshot(snapshot: AllotmentSnapshot): Allotment {
    const { id, version, ...rest } = snapshot;
    if (!Array.isArray(rest.unitIds) || rest.unitIds.length === 0 || !Number.isInteger(rest.guests)) {
      throw new Error(`Corrupted allotment ${id}`);
    }
    return new Allotment(new Id(id), version, rest);
  }

  /** The units named, one per room, in the type's order: a copy. */
  get unitIds(): string[] {
    return [...this.#s.unitIds];
  }

  toSnapshot(): AllotmentSnapshot {
    return { id: this._id.value, version: this.version, ...this.#s, unitIds: [...this.#s.unitIds] };
  }
}
