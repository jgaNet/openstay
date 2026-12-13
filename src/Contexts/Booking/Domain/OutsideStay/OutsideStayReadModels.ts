import { CurrencyCode } from '@SharedKernel/Domain/Money';

import { OutsideChannel } from './OutsideChannel';

/**
 * A stay taken elsewhere as its listing's host side reads it (the outside-stays storm): never a traveller, the search or an administrator.
 * `checkIn` is its first night and `checkOut` the day after its last (YYYY-MM-DD); every field the host completes is null until said.
 * `stayed` says whether it counts in the figures: it stands, or its event left its calendar once its first night had come.
 */
export interface OutsideStayView {
  id: string;
  listingId: string;
  source: 'imported' | 'recorded';
  checkIn: string;
  checkOut: string;
  nights: number;
  channel: OutsideChannel | null;
  guestName: string | null;
  guests: number | null;
  amount: number | null;
  currency: CurrencyCode | null;
  notes: string | null;
  status: 'active' | 'ended' | 'cancelled';
  stayed: boolean;
  /** Whether its guest's name was erased: three years after the stay ended, or when the host's account closed. */
  guestErased: boolean;
}

/** What a host earned elsewhere in a month and a currency (the outside-stays storm): the amounts of the stays that arrive in it. */
export interface OutsideEarningsMonth {
  /** YYYY-MM. */
  month: string;
  currency: CurrencyCode;
  /** In the currency's minor unit: what the host said each stay was let for, never what Port Ouvert moved. */
  amount: number;
  stays: number;
}

/** The tourist tax a host has to declare for a city and a month (the outside-stays storm): the nights of the stays whose channel did not collect it. */
export interface TouristTaxToDeclare {
  city: string;
  /** YYYY-MM. */
  month: string;
  nights: number;
  /** The nights times the guests, each stay's guests one when the host has not said. */
  guestNights: number;
  /** The listing's currency, in which the city's rate is read. */
  currency: string;
  /** In the currency's minor unit, at the city's rate on each night; 0 for a night no rule of the city covers. */
  amount: number;
}

/** Whether the host's channel collects the tourist tax for them (the outside-stays storm). */
export interface ChannelTouristTaxView {
  channel: OutsideChannel;
  collects: boolean;
}
