# 200. The server says when it is ready, and stops cleanly

Date: 2026-12-22. **Accepted**, by the maintainer, who validated the production hardening plan (finding F12 of the audit of
21 December 2026, step 4) and asked for it: « Oui, enchaîne sur la PR 4 ».

## Context

- **The probes asked only whether the port was open.** Kubernetes' startup, readiness and liveness probes were TCP checks: a server
  whose database could not be reached was "ready" and received requests it could only fail.
- **A stop cut whatever was under way.** The container runs `node` as PID 1, and node installs no handler of its own for SIGTERM in
  that place: the signal of a deploy was ignored, and the process was killed at the end of the grace period (30 s), in the middle
  of what it did. And `stop()` closed the database without waiting for the transactions under way: a command waiting for the payment
  provider when the stop came lost what the provider did (the end-to-end test of this decision shows it: the payment the provider
  opened is not kept, and the booking stays `due`).

## Decision

- **Two probes, outside the API's grammar and its rate limits**, answered to anyone and saying nothing of the state:
  - `GET /health/live` answers 200 while the process answers at all. A database that cannot be reached never restarts the process,
    which would find it just as unreachable.
  - `GET /health/ready` answers 200 when the database answers one statement within two seconds and the process is not stopping;
    503 otherwise, with the reason (`stopping`, `database`).
  - The deployment's startup and readiness probes ask `/health/ready`, its liveness probe `/health/live`.
- **The process stops on SIGTERM and SIGINT, once**:
  1. it says it stops (readiness answers 503) and keeps answering for `SHUTDOWN_DRAIN_SECONDS` (5), the time the cluster takes
     to stop sending it requests;
  2. it closes: no new request, the requests in flight answered, the timers of the sweeps and of the notices and the leadership
     stopped;
  3. it waits for the write transactions under way, and the ones queued behind them, to end, 10 seconds at most;
  4. it closes the database and ends with 0. A close that fails, or outlasts `SHUTDOWN_FORCE_SECONDS` (30), ends with 1.
- **The grace period is 45 seconds**, above the force bound.

## Consequences

- A deploy (one replica, `Recreate`) no longer waits 30 s for a kill, nor cuts a transaction: a command waiting for the provider
  ends and commits first. A command still waiting after 10 s is cut as before; steps C2 and C3 of the plan, which record a request
  to the provider before it is sent, make that case recoverable.
- An operation accepted (202) whose command had not reached the database when the stop came is lost with the process, as before: its
  client sees it never end, and asks again.
- The readiness probe makes one statement every 5 seconds on the connection the requests use; it is not counted by the rate limits.
- Two replicas and a rolling update stay for later (step 16), once each transaction has a connection of its own (B) and the global
  write lock is replaced (E).
