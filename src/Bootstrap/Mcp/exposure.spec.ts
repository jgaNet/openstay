import { loadExposures, parseExposure, validateExposures } from './exposure';
import { operations } from './operations';
import { INSTRUCTIONS } from './AkosteMcpServer';

/**
 * The check of ADR 101: the fragments under `exposure/` are held to the transport's table, and a fragment that
 * contradicts what the code says is refused before anything is served.
 */
describe('the exposure fragments', () => {
  const exposures = loadExposures(process.cwd());

  it('name operations of the table only, once each, and agree with what the code says', () => {
    expect(validateExposures(exposures, operations)).toEqual([]);
    expect(exposures.length).toBeGreaterThan(0);
  });

  it('describe each tool in the person’s words: no decision number, no risk level, no scope (ADR 113)', () => {
    for (const exposure of exposures) {
      expect(exposure.mcp.description).not.toMatch(/ADR \d|\bL[0-4]\b|\w+:(read|write)\b/);
    }
  });

  it('mark one profile, the read of the signed-in account, under profile:read', () => {
    expect(exposures.filter(exposure => exposure.mcp.profile).map(exposure => exposure.mcp.name)).toEqual([
      'get_my_account',
    ]);
  });

  it('are the catalogue: the public reads, the traveller’s journey, the host’s journey over a listing, and the approvals the engaging ones run on', () => {
    expect(exposures.map(exposure => exposure.mcp.name).sort()).toEqual([
      'accept_booking_request',
      'accept_setting_proposal',
      'add_calendar_entry',
      'add_feature_beneficiary',
      'add_listing_photo',
      'add_room_type',
      'add_trip_stage',
      'add_trip_visits',
      'add_units',
      'allot_rooms',
      'answer_claim',
      'appeal_report',
      'archive_listing',
      'attach_booking_to_stage',
      'attach_calendar_entry_to_trip',
      'block_nights',
      'block_nights_in_listings',
      'block_units',
      'calculate_total_price',
      'cancel_booking',
      'cancel_outside_stay',
      'change_booking_dates',
      'change_trip',
      'change_trip_stage',
      'change_trip_visit',
      'check_availability',
      'clear_seasonal_prices',
      'clear_trader_information',
      'complete_calendar_entry_guide_step',
      'complete_outside_stay',
      'complete_trip_visit_guide_step',
      'confirm_appeal',
      'confirm_arrival',
      'confirm_booking',
      'confirm_transfer',
      'connect_establishment',
      'contest_transfer',
      'correct_invoice',
      'count_audience',
      'create_booking_quote',
      'create_promotion_code',
      'create_trip',
      'declare_amenities',
      'declare_house_rules',
      'declare_invoicing_details',
      'declare_paid_directly',
      'declare_settings',
      'declare_tourist_tax',
      'declare_trader_information',
      'decline_booking_request',
      'delete_trip',
      'describe_listing',
      'describe_passport',
      'detach_booking_from_stage',
      'detach_calendar_entry_from_trip',
      'disconnect_establishment',
      'dismiss_report',
      'draft_listing',
      'edit_listing',
      'extend_feature_reservation',
      'favourite_listing',
      'find_account_by_email',
      'get_accommodation_details',
      'get_accommodation_reviews',
      'get_acting_session',
      'get_approval',
      'get_arrival_instructions',
      'get_bank_details',
      'get_bank_details_proposal',
      'get_booking',
      'get_booking_claims',
      'get_booking_conditions',
      'get_booking_history',
      'get_booking_payment',
      'get_booking_reviews',
      'get_booking_sources',
      'get_calendar_conflicts',
      'get_calendar_entry_guide',
      'get_calendar_link',
      'get_card_check',
      'get_channel_activity',
      'get_channel_connection',
      'get_channel_tourist_taxes',
      'get_claim',
      'get_conversation',
      'get_deposit',
      'get_establishment',
      'get_event_types',
      'get_exchange_rates',
      'get_feature',
      'get_guest_reviews',
      'get_host_bookings',
      'get_host_occupancy',
      'get_host_page',
      'get_host_rating',
      'get_imported_calendars',
      'get_invoice',
      'get_invoicing_details',
      'get_issued_invoices',
      'get_listing_bookings',
      'get_listing_checklist',
      'get_listing_history',
      'get_listing_settings',
      'get_listing_to_moderate',
      'get_listing_translations',
      'get_my_account',
      'get_my_bookings',
      'get_my_calendar',
      'get_my_calendar_link',
      'get_my_conversations',
      'get_my_earnings',
      'get_my_favourites',
      'get_my_holds',
      'get_my_host_pages',
      'get_my_listings',
      'get_my_organisations',
      'get_my_passport',
      'get_my_payouts',
      'get_my_quotes',
      'get_my_receipts',
      'get_my_reserved_features',
      'get_my_statement',
      'get_my_team_conversation',
      'get_my_trips',
      'get_nightly_prices',
      'get_nights_booked',
      'get_notice_preferences',
      'get_organisation',
      'get_outside_earnings',
      'get_outside_stays',
      'get_payment_instructions',
      'get_payout_account',
      'get_payout_schedule',
      'get_platform_fees',
      'get_promotion_codes',
      'get_quote',
      'get_report',
      'get_review_rules',
      'get_room_type',
      'get_shared_visit_guides',
      'get_stage_events',
      'get_stage_sights',
      'get_team_conversation',
      'get_tourist_tax_collected',
      'get_tourist_tax_to_declare',
      'get_trader_information',
      'get_travel_legs',
      'get_traveller_passport',
      'get_trip',
      'get_trip_calendar_link',
      'get_trip_now',
      'get_trip_visit_guide',
      'get_unread_messages',
      'hold_nights',
      'invite_trip_companion',
      'join_trip',
      'keep_trip_suggestion',
      'leave_shared_visit_guide',
      'leave_trip',
      'link_outside_calendars',
      'list_appeals',
      'list_features',
      'list_reports',
      'list_reserved_features',
      'list_setting_proposals',
      'list_team_conversations',
      'list_verification_requests',
      'locate_establishment',
      'locate_listing',
      'manage_listing_photos',
      'map_room_types',
      'mark_conversation_read',
      'merge_setting_proposal',
      'message_accounts',
      'move_listing_to_organisation',
      'open_claim',
      'open_damage_claim',
      'open_establishment',
      'open_feature',
      'open_host_page',
      'open_passport_photo_upload_link',
      'open_payout_account',
      'open_photo_upload_link',
      'pass_activity',
      'pass_stage_proposal',
      'pass_trip_suggestion',
      'pause_channel_connection',
      'pay_booking',
      'pick_host_page_listings',
      'preview_date_change',
      'preview_refund',
      'preview_stage_move',
      'propose_bank_details',
      'propose_setting',
      'publish_listing',
      'rate_shared_visit_guide',
      'record_outside_stay',
      'refund_booking',
      'refuse_listing_verification',
      'refuse_setting_proposal',
      'reinstate_listing',
      'release_hold',
      'remind_trip_visit',
      'remove_calendar_entry',
      'remove_calendar_entry_guide',
      'remove_feature_beneficiary',
      'remove_listing_photo',
      'remove_passport_photo',
      'remove_trip_member',
      'remove_trip_stage',
      'remove_trip_visit',
      'remove_trip_visit_guide',
      'rename_host_page',
      'renew_my_calendar_link',
      'renew_trip_calendar_link',
      'renew_trip_invitation',
      'reorder_listing_photos',
      'reply_to_review',
      'report_message',
      'report_passport_photo',
      'report_review',
      'request_approval',
      'request_invoice',
      'reschedule_trip_stage',
      'reserve_feature',
      'reset_calendar_entry_guide_progress',
      'reset_trip_visit_guide_progress',
      'resume_channel_connection',
      'retry_deposit_hold',
      'reverse_appeal',
      'review_guest',
      'review_stay',
      'rotate_calendar_link',
      'save_calendar_entry_guide',
      'save_trip_visit_guide',
      'search_accommodations',
      'search_activities',
      'search_room_types',
      'send_message',
      'set_arrival_days',
      'set_arrival_instructions',
      'set_bank_details',
      'set_booking_mode',
      'set_booking_window',
      'set_channel_tourist_tax',
      'set_discounts',
      'set_event_venue',
      'set_extra_guest_fee',
      'set_free_hosting',
      'set_last_minute_discount',
      'set_listing_country',
      'set_listing_currency',
      'set_listing_default_language',
      'set_listing_time_zone',
      'set_listing_visibility',
      'set_local_tips',
      'set_night_restrictions',
      'set_nightly_prices',
      'set_passport_photo',
      'set_passport_visibility',
      'set_payout_schedule',
      'set_registration_number',
      'set_room_type_price',
      'set_seasonal_price',
      'set_seasonal_price_in_listings',
      'set_stay_limits',
      'set_travel_preferences',
      'set_trip_journey_ends',
      'share_trip_visit_guide',
      'show_activity_search',
      'show_availability',
      'show_booking',
      'show_host_dashboard',
      'show_listing_photos',
      'show_listing_preview',
      'show_my_calendar',
      'show_my_passport',
      'show_quote',
      'show_search_results',
      'show_stage_outings',
      'show_stage_sights',
      'show_traveller_dashboard',
      'show_traveller_passport',
      'show_trip_visit_guide',
      'start_acting_as',
      'start_calendar_entry_guide',
      'start_conversation',
      'start_trip_visit_guide',
      'stop_acting_as',
      'suggest_trip_visits',
      'suspend_listing',
      'take_shared_visit_guide',
      'translate_establishment',
      'translate_listing',
      'translate_room_type',
      'unblock_nights',
      'unfavourite_listing',
      'unshare_trip_visit_guide',
      'update_calendar_entry',
      'uphold_report',
      'upload_listing_photos',
      'verify_card',
      'verify_listing',
      'wait_for_approval',
      'waive_deposit',
      'write_to_team',
    ]);
    for (const name of ['add_listing_photo', 'reorder_listing_photos', 'remove_listing_photo']) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Listings',
        mcp: { read_only: false, risk: 'L2', approval: 'none' },
        security: { caller: 'signed-in', scopes: ['accommodation:write'] },
        execution: { idempotent: false },
      });
    }
    // The files a host sends in ChatGPT, imported at once (feature import-listing-photos): a file already imported adds nothing, so
    // the tool is idempotent; its files are read from their provider's addresses, so it reaches an outside system.
    expect(exposures.find(exposure => exposure.mcp.name === 'upload_listing_photos')).toMatchObject({
      operation: 'ImportListingPhotos',
      context: 'Listings',
      mcp: { read_only: false, risk: 'L2', approval: 'none', file_params: ['photos'], open_world: true },
      security: { caller: 'signed-in', scopes: ['accommodation:write'] },
      execution: { idempotent: true },
    });
    // A host's page, the direct channel (the direct-channel storm): its commands at L2 with no approval, and its read by anyone.
    for (const name of ['open_host_page', 'rename_host_page', 'pick_host_page_listings']) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Listings',
        mcp: { read_only: false, risk: 'L2', approval: 'none' },
        security: { caller: 'signed-in', scopes: ['accommodation:write'] },
      });
    }
    expect(exposures.find(exposure => exposure.mcp.name === 'get_booking_sources')).toMatchObject({
      context: 'Booking',
      mcp: { read_only: true, risk: 'L1', approval: 'none' },
      security: { caller: 'signed-in', scopes: ['booking:read'] },
    });
    expect(exposures.find(exposure => exposure.mcp.name === 'get_host_page')).toMatchObject({
      context: 'Listings',
      mcp: { read_only: true, risk: 'L0' },
      security: { caller: 'anyone', scopes: [] },
    });
    // A hotel's texts in another language (ADR 126): the same text again changes nothing, so the tools are idempotent.
    for (const name of ['translate_establishment', 'translate_room_type']) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Hotels',
        mcp: { read_only: false, risk: 'L2', approval: 'none' },
        security: { caller: 'signed-in', scopes: ['accommodation:write'] },
        execution: { idempotent: true },
      });
    }
    // The hotels (the hotels storm): the traveller's public reads, and the commands of the host and the traveller at L2.
    for (const name of ['search_room_types', 'get_room_type', 'get_establishment']) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Hotels',
        mcp: { read_only: true, risk: 'L0' },
        security: { caller: 'anyone', scopes: [] },
      });
    }
    for (const name of [
      'open_establishment',
      'locate_establishment',
      'add_room_type',
      'add_units',
      'set_room_type_price',
      'block_units',
    ]) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Hotels',
        mcp: { read_only: false, risk: 'L2', approval: 'none' },
        security: { caller: 'signed-in', scopes: ['accommodation:write'] },
        execution: { idempotent: false },
      });
    }
    // The channel manager's connection (the hotel-distribution storm): the members' reads, and the owner's and managers' commands at L2.
    for (const name of ['get_channel_connection', 'get_channel_activity']) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Distribution',
        mcp: { read_only: true, risk: 'L1' },
        security: { caller: 'signed-in', scopes: ['accommodation:read'] },
      });
    }
    for (const name of [
      'connect_establishment',
      'map_room_types',
      'pause_channel_connection',
      'resume_channel_connection',
      'disconnect_establishment',
    ]) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Distribution',
        mcp: { read_only: false, risk: 'L2', approval: 'none' },
        security: { caller: 'signed-in', scopes: ['accommodation:write'] },
        execution: { idempotent: false },
      });
    }
    expect(exposures.find(exposure => exposure.mcp.name === 'allot_rooms')).toMatchObject({
      context: 'Hotels',
      mcp: { read_only: false, risk: 'L2' },
      security: { caller: 'signed-in', scopes: ['booking:write'] },
    });
    // The feature reservations (the feature-reservations storm): an administrator's reads under moderation:read, the features
    // reserved now read by anyone, and the reservations an account benefits from under profile:read.
    for (const name of ['list_features', 'get_feature']) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Activations',
        mcp: { read_only: true, risk: 'L1', approval: 'none' },
        security: { caller: 'signed-in', scopes: ['moderation:read'] },
      });
    }
    for (const name of [
      'reserve_feature',
      'add_feature_beneficiary',
      'remove_feature_beneficiary',
      'extend_feature_reservation',
      'open_feature',
    ]) {
      expect(exposures.find(exposure => exposure.mcp.name === name)).toMatchObject({
        context: 'Activations',
        mcp: { read_only: false, risk: 'L3', approval: 'required' },
        security: { caller: 'signed-in', scopes: ['moderation:write'] },
        execution: { idempotent: false },
      });
    }
    expect(exposures.find(exposure => exposure.mcp.name === 'list_reserved_features')).toMatchObject({
      context: 'Activations',
      mcp: { read_only: true, risk: 'L0' },
      security: { caller: 'anyone', scopes: [] },
    });
    expect(exposures.find(exposure => exposure.mcp.name === 'get_my_reserved_features')).toMatchObject({
      context: 'Activations',
      mcp: { read_only: true, risk: 'L1' },
      security: { caller: 'signed-in', scopes: ['profile:read'] },
    });
    // Every engaging operation runs on an approval (ADR 100); nothing else is above L2.
    expect(
      exposures
        .filter(exposure => exposure.mcp.risk === 'L3' || exposure.mcp.risk === 'L4')
        .map(exposure => [exposure.mcp.name, exposure.mcp.approval])
        .sort(),
    ).toEqual([
      ['accept_booking_request', 'required'],
      ['accept_setting_proposal', 'required'],
      // An administrator's decisions on a feature's reservation run on their approval (ADR 223), as Moderation's do.
      ['add_feature_beneficiary', 'required'],
      ['archive_listing', 'required'],
      ['cancel_booking', 'required'],
      ['change_booking_dates', 'required'],
      ['confirm_appeal', 'required'],
      // Confirming an arrival pays the host, waiving a deposit gives up the venue's cover: each runs on the person's approval.
      ['confirm_arrival', 'required'],
      ['confirm_booking', 'required'],
      ['confirm_transfer', 'required'],
      ['declare_paid_directly', 'required'],
      ['dismiss_report', 'required'],
      ['extend_feature_reservation', 'required'],
      ['merge_setting_proposal', 'required'],
      ['message_accounts', 'required'],
      ['open_feature', 'required'],
      ['pay_booking', 'required'],
      ['publish_listing', 'required'],
      ['refund_booking', 'required'],
      ['refuse_listing_verification', 'required'],
      ['refuse_setting_proposal', 'required'],
      ['reinstate_listing', 'required'],
      ['remove_feature_beneficiary', 'required'],
      ['reserve_feature', 'required'],
      ['reverse_appeal', 'required'],
      ['set_bank_details', 'required'],
      // Acting as an account runs on the administrator's approval (ADR 158).
      ['start_acting_as', 'required'],
      ['uphold_report', 'required'],
      ['verify_listing', 'required'],
      ['waive_deposit', 'required'],
    ]);
  });

  const fragment = (overrides: Record<string, unknown> = {}) =>
    JSON.stringify({
      operation: 'GetRates',
      context: 'Pricing',
      mcp: { name: 'get_exchange_rates', description: 'The rates', read_only: true, risk: 'L0', approval: 'none' },
      security: { caller: 'anyone', scopes: [] },
      execution: { idempotent: true },
      ...overrides,
    });

  it('refuse a malformed fragment at parse, naming the field', () => {
    expect(() => parseExposure('- a list', 'x.yaml')).toThrow(/YAML mapping/);
    expect(() => parseExposure(fragment({ mcp: { name: 'Bad Name' } }), 'x.yaml')).toThrow(/mcp\.name/);
    expect(() => parseExposure(fragment({ execution: {} }), 'x.yaml')).toThrow(/execution\.idempotent/);
    expect(() =>
      parseExposure(
        fragment({ mcp: { name: 'ok_name', description: 'd', read_only: true, risk: 'L9', approval: 'none' } }),
        'x.yaml',
      ),
    ).toThrow(/mcp\.risk/);
  });

  it('hold the scopes to the levels and to the published list (ADR 104)', () => {
    const parsed = (overrides: Record<string, unknown>) => parseExposure(fragment(overrides), 'x.yaml');
    const quote = (risk: string, scopes: string[]) =>
      parsed({
        operation: 'QuoteStay',
        context: 'Booking',
        mcp: { name: 'create_booking_quote', description: 'd', read_only: false, risk, approval: 'none' },
        security: { caller: 'signed-in', scopes },
        execution: { idempotent: false },
      });
    expect(validateExposures([quote('L2', ['booking:write'])], operations)).toEqual([]);
    expect(validateExposures([quote('L2', ['booking:read'])], operations)).toEqual([
      expect.stringMatching(/needs a :write scope/),
    ]);
    const approved = parsed({
      operation: 'QuoteStay',
      context: 'Booking',
      mcp: { name: 'create_booking_quote', description: 'd', read_only: false, risk: 'L3', approval: 'required' },
      security: { caller: 'signed-in', scopes: ['booking:write'] },
      execution: { idempotent: false },
    });
    expect(validateExposures([approved], operations)).toEqual([expect.stringMatching(/takes no approval/)]);
    expect(validateExposures([quote('L2', ['everything'])], operations)).toEqual([
      expect.stringMatching(/not a scope Akoste publishes/),
      expect.stringMatching(/needs a :write scope/),
    ]);
    const read = parsed({
      mcp: { name: 'get_exchange_rates', description: 'd', read_only: true, risk: 'L1', approval: 'none' },
      security: { caller: 'signed-in', scopes: ['booking:write'] },
    });
    expect(validateExposures([read], operations)).toEqual([expect.stringMatching(/L1\) needs a :read scope/)]);
    // A personal read of the person's own approvals needs no scope beyond being signed in (ADR 119); a write always names one.
    const own = parsed({
      operation: 'GetApproval',
      context: 'Accounts',
      mcp: { name: 'get_approval', description: 'd', read_only: true, risk: 'L1', approval: 'none' },
      security: { caller: 'signed-in', scopes: [] },
    });
    expect(validateExposures([own], operations)).toEqual([]);
    expect(validateExposures([quote('L2', [])], operations)).toEqual([
      expect.stringMatching(/names the scope an agent needs/),
      expect.stringMatching(/needs a :write scope/),
    ]);
  });

  it('hold the profile to one personal read of the account under profile:read (ADR 113)', () => {
    const parsed = (overrides: Record<string, unknown>) => parseExposure(fragment(overrides), 'x.yaml');
    const me = (name: string, risk: string, scopes: string[]) =>
      parsed({
        operation: 'GetMyAccount',
        context: 'Accounts',
        mcp: { name, description: 'd', read_only: true, risk, approval: 'none', profile: true },
        security: { caller: 'signed-in', scopes },
        execution: { idempotent: true },
      });
    expect(validateExposures([me('get_my_account', 'L1', ['profile:read'])], operations)).toEqual([]);
    expect(validateExposures([me('get_my_account', 'L1', ['booking:read'])], operations)).toEqual([
      expect.stringMatching(/the profile is a personal read \(L1\) under profile:read/),
    ]);
    expect(
      validateExposures(
        [me('get_my_account', 'L1', ['profile:read']), me('me_again', 'L1', ['profile:read'])],
        operations,
      ),
    ).toEqual([expect.stringMatching(/the profile is one tool, not 2/)]);
    expect(() =>
      parseExposure(
        fragment({
          mcp: { name: 'ok_name', description: 'd', read_only: true, risk: 'L0', approval: 'none', profile: 'yes' },
        }),
        'x.yaml',
      ),
    ).toThrow(/mcp\.profile/);
  });

  it('refuse a fragment that contradicts the table', () => {
    const parsed = (overrides: Record<string, unknown>) => parseExposure(fragment(overrides), 'x.yaml');
    expect(validateExposures([parsed({ operation: 'ExpireBookingRequests', context: 'Booking' })], operations)).toEqual(
      [expect.stringMatching(/no operation of that name/)],
    );
    expect(
      validateExposures(
        [
          parsed({
            operation: 'QuoteStay',
            context: 'Booking',
            security: { caller: 'signed-in', scopes: ['booking:write'] },
          }),
        ],
        operations,
      ),
    ).toEqual([
      expect.stringMatching(/read_only is false of a command/),
      expect.stringMatching(/risk is L2 at least/),
      expect.stringMatching(/takes no idempotency key/),
    ]);
    expect(
      validateExposures(
        [
          parsed({
            mcp: { name: 'get_exchange_rates', description: 'd', read_only: true, risk: 'L3', approval: 'none' },
          }),
        ],
        operations,
      ),
    ).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/runs on an approval/),
        expect.stringMatching(/only a public read/),
      ]),
    );
    expect(validateExposures([parsed({ security: { caller: 'anyone', scopes: ['x'] } })], operations)).toEqual([
      expect.stringMatching(/requires no scope/),
      expect.stringMatching(/not a scope Akoste publishes/),
    ]);
    expect(
      validateExposures([parsed({}), parsed({ operation: 'GetListing', context: 'Listings' })], operations),
    ).toEqual([expect.stringMatching(/already used/)]);
  });

  it('render a read in a view the server has, and only a read (ADR 135)', () => {
    const parsed = (overrides: Record<string, unknown>) => parseExposure(fragment(overrides), 'x.yaml');
    const preview = (ui: string) =>
      parsed({
        operation: 'GetListing',
        context: 'Listings',
        mcp: { name: 'show_listing_preview', description: 'd', read_only: true, risk: 'L0', approval: 'none', ui },
      });
    expect(preview('listing-preview').mcp.ui).toBe('listing-preview');
    expect(validateExposures([preview('listing-preview')], operations)).toEqual([]);
    expect(validateExposures([preview('nowhere')], operations)).toEqual([expect.stringMatching(/not a view/)]);
    expect(() => preview('')).toThrow(/mcp\.ui/);
    const command = parsed({
      operation: 'QuoteStay',
      context: 'Booking',
      mcp: {
        name: 'create_booking_quote',
        description: 'd',
        read_only: false,
        risk: 'L2',
        approval: 'none',
        ui: 'listing-preview',
      },
      security: { caller: 'signed-in', scopes: ['booking:write'] },
      execution: { idempotent: false },
    });
    expect(validateExposures([command], operations)).toEqual([expect.stringMatching(/a view renders a read/)]);
    expect(exposures.filter(exposure => exposure.mcp.ui).map(exposure => exposure.mcp.name)).toEqual([
      'edit_listing',
      'manage_listing_photos',
      'show_activity_search',
      'show_availability',
      'show_booking',
      'show_host_dashboard',
      'show_listing_photos',
      'show_listing_preview',
      'show_my_calendar',
      'show_my_passport',
      'show_quote',
      'show_search_results',
      'show_stage_outings',
      'show_stage_sights',
      'show_traveller_dashboard',
      'show_traveller_passport',
      'show_trip_visit_guide',
    ]);
  });

  it('point each tool that reads what a view shows at the view, in its own description, where a host that reads only the tools finds it', () => {
    const twins: Record<string, string> = {
      search_accommodations: 'show_search_results',
      check_availability: 'show_availability',
      get_booking: 'show_booking',
      get_quote: 'show_quote',
      create_booking_quote: 'show_quote',
      get_host_bookings: 'show_host_dashboard',
      get_accommodation_details: 'show_listing_preview',
      add_listing_photo: 'show_listing_photos',
      upload_listing_photos: 'show_listing_photos',
      remove_listing_photo: 'show_listing_photos',
      reorder_listing_photos: 'show_listing_photos',
      get_my_passport: 'show_my_passport',
      get_traveller_passport: 'show_traveller_passport',
      get_my_bookings: 'show_traveller_dashboard',
    };
    const described = Object.fromEntries(exposures.map(exposure => [exposure.mcp.name, exposure.mcp.description]));
    for (const [tool, view] of Object.entries(twins))
      expect([tool, described[tool]]).toEqual([tool, expect.stringContaining(view)]);
    // A tool that only reads what a view shows says first that the view is what the person sees: an assistant that reads the
    // start of a description calls the view, and keeps the tool for chaining.
    const reads = Object.entries(twins).filter(([tool]) => /^(get|search|check)_/.test(tool));
    for (const [tool, view] of reads)
      expect([tool, described[tool].split('. ')[0]]).toEqual([
        tool,
        expect.stringMatching(new RegExp(`^To show .*call ${view}`)),
      ]);
  });

  it('tell the assistant that a stay confirmed is not paid yet, and to ask for the payment at once, before it lapses', () => {
    const confirm = exposures.find(exposure => exposure.mcp.name === 'confirm_booking')!.mcp.description;
    expect(confirm).toContain('not paid yet');
    expect(confirm).toContain('get_booking_payment');
    expect(confirm).toContain('"PayBooking"');
    expect(confirm).toContain('without waiting to be asked');
    // The server's instructions say it too, for a client that reads them before any tool.
    expect(INSTRUCTIONS).toContain('A booking confirmed is not paid yet');
    expect(INSTRUCTIONS).toContain('(PayBooking) in the same turn');
  });
});
