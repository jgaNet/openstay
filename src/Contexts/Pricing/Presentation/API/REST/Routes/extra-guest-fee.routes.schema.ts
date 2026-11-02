// The fee: each a whole number. Which guests it includes (1 to 20) and what it costs (0 or more) is the domain's to say.
export const ExtraGuestFeeBodySchema = {
  type: 'object',
  required: ['fromGuests', 'perGuestPerNight'],
  properties: { fromGuests: { type: 'number' }, perGuestPerNight: { type: 'number' } },
};
