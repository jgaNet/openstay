-- What a restored database must hold before the application is started on it (ADR 201). Each check counts what breaks a rule the
-- application keeps across tables; any count above zero stops psql (ON_ERROR_STOP) with the checks that failed.
DO $$
DECLARE
  failed TEXT[] := '{}';
  n BIGINT;
BEGIN
  -- A committed transaction never leaves an outbox entry staged: one in a dump is one that should not exist.
  SELECT COUNT(*) INTO n FROM architecture.outbox WHERE status = 'staged';
  IF n > 0 THEN failed := failed || format('%s outbox entries are staged', n); END IF;

  -- The claims of the processes that ran before the dump are released (release.sql).
  SELECT COUNT(*) INTO n FROM architecture.outbox WHERE claimed_by IS NOT NULL OR claimed_until IS NOT NULL;
  IF n > 0 THEN failed := failed || format('%s outbox entries are still claimed: run release.sql', n); END IF;

  -- A night taken for good is taken by a booking that exists.
  SELECT COUNT(*) INTO n FROM booking.booked_nights b
    WHERE b.held_until IS NULL AND NOT EXISTS (SELECT 1 FROM booking.bookings k WHERE k.id = b.booking_id);
  IF n > 0 THEN failed := failed || format('%s nights are booked by no booking', n); END IF;

  -- A booking's payment is the payment of a booking that exists.
  SELECT COUNT(*) INTO n FROM payments.payments p
    WHERE NOT EXISTS (SELECT 1 FROM booking.bookings k WHERE k.id = p.booking_id);
  IF n > 0 THEN failed := failed || format('%s payments are of no booking', n); END IF;

  IF array_length(failed, 1) > 0 THEN
    RAISE EXCEPTION 'The restored database is not consistent: %', array_to_string(failed, '; ');
  END IF;
  RAISE NOTICE 'The restored database is consistent';
END
$$;
