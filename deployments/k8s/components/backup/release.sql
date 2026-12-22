-- After a restore (ADR 201): the outbox entries a process had claimed when the dump was made are claimed by nobody now; the next
-- relay publishes them (ADR 184), and a subscriber that already handled one finds it in its inbox.
UPDATE architecture.outbox SET claimed_by = NULL, claimed_until = NULL WHERE claimed_by IS NOT NULL OR claimed_until IS NOT NULL;
