---
name: verify-integration-reconnect
description: "Formally model-check HeyForm's OAuth2 integration token refresh, account reconnect, and Bull delivery hold/resend protocol with TLA+/TLC. Use whenever changing IntegrationAuthService refresh/reconnect/disconnect logic, IntegrationService waiting/resend flows, IntegrationQueue failure handling, or ConnectionRepository/IntegrationRepository reconnect mutations."
---

# Verify HeyForm OAuth2 Integration Reconnect Protocol

Exhaustively checks every interleaving of concurrent OAuth2 token refresh, user account reconnection, and Bull submission delivery/hold/resend using TLA+ (`IntegrationReconnect.tla`) and TLC.

## Properties checked

- **`NoStaleTokenOverwrite`** — A token refresh that began before a user reconnected the OAuth2 account never overwrites the newer reconnected tokens. *Harm prevented:* silently reverting a fresh OAuth grant to an expiring or revoked token.
- **`ActiveConnectionHasActiveIntegration`** — Once concurrent refresh and reconnect operations settle, an `ACTIVE` OAuth2 connection never leaves a configured integration attached to it in `NEEDS_RECONNECT`. *Harm prevented:* a user reconnects their account, sees it active, yet form deliveries stay paused forever.
- **`NoStrandedWaitingSubmissions`** — Once concurrent refresh, reconnect, and delivery-failure hooks settle, an `ACTIVE` OAuth2 connection never leaves a submission stuck in `WAITING` with no queued or active delivery job. *Harm prevented:* silent permanent loss of form submission deliveries after a reconnect.
- **`NoDeadlock`** — Every reachable state either makes progress or reaches a valid quiescent state. *Harm prevented:* lock/wait cycles between delivery jobs and reconnect resends.

## Coverage record and sync commit

- **Sync commit:** `2b9eaea5`
- **Covered files and functions:**
  - `packages/server/src/service/integration-auth.service.ts` — `refresh()`, `connectionNeedsReconnect()`, `completeAuthorization()`, `resumeConnection()`, `getConnectionAccessToken()`
  - `packages/server/src/service/integration.service.ts` — `holdForReconnect()`, `resendIfActive()`, `resendWaiting()`, `requeue()`, `addQueue()`
  - `packages/server/src/queue/integration-queue.ts` — `IntegrationQueue.process()`, `IntegrationQueue.recordFailure()`
  - `packages/server/src/repository/integration/mongo-connection.repository.ts`, `pg-connection.repository.ts`, `mysql-connection.repository.ts` — `reconnect()`, `updateTokens()`, `markNeedsReconnect()`
  - `packages/server/src/repository/integration/mongo-integration.repository.ts`, `pg-integration.repository.ts`, `mysql-integration.repository.ts` — `markConnectionNeedsReconnect()`, `claimWaiting()`

Check whether a change touches this verified code before skipping the check:

```sh
git diff --name-only 2b9eaea5 -- \
  packages/server/src/service/integration-auth.service.ts \
  packages/server/src/service/integration.service.ts \
  packages/server/src/queue/integration-queue.ts \
  packages/server/src/repository/integration/
```

Move the sync commit above forward **only** after reading the changed code, updating `IntegrationReconnect.tla` if the protocol changed, re-running TLC, and confirming the model still accurately describes the code at the new commit.

## How to run

Run TLC directly with the pinned TLA+ Tools release (`v1.8.0`, SHA-256 verified):

```sh
.agents/skills/verify-integration-reconnect/scripts/run-tlc.sh
```

Read every TLC result with the pstack `/statechart` skill against `IntegrationReconnect.tla`, `IntegrationReconnect.cfg`, and the plain-English view `IntegrationReconnect.view.mjs`. `/statechart` reports each broken invariant as its shortest plain-English step sequence and draws the state transition chart when the check passes.

## Known baseline status (`2b9eaea5`)

- All four invariants (`NoStaleTokenOverwrite`, `ActiveConnectionHasActiveIntegration`, `NoStrandedWaitingSubmissions`, `NoDeadlock`) **hold** across all 73 reachable states (124 generated, depth 14).
- The prior race between `connectionService.markNeedsReconnect()` and `integrationService.markConnectionNeedsReconnect()` was closed by re-reading the connection after marking integrations and calling `resumeConnection()` if a concurrent reconnect bumped `tokenVersion` and restored `ACTIVE` (`packages/server/src/service/integration-auth.service.ts`) (`3cfc60bc`). Breaking that recheck in the model makes `ActiveConnectionHasActiveIntegration` fail.

## Real bug vs. modeling error

Whenever TLC reports a counterexample:
1. Map every step of the trace back to the exact line in the covered files above.
2. Replay the exact step sequence against the real `IntegrationAuthService`, `IntegrationService`, and `IntegrationQueue` classes in a temporary `ts-node` test script.
3. If the replay reproduces the invariant violation in real code, it is a **real bug** — keep the finding and report it in code terms.
4. If the real code cannot execute one of the trace steps (for example, because a new lock, SQL condition, or transaction prevents that interleaving), the model has drifted — fix the action in `IntegrationReconnect.tla` to match the real atomic boundaries and re-run.

## Updating the model for intended changes

1. Check each modified function in the coverage list to verify what is one indivisible atomic DB/Redis step in the code (across MongoDB, PostgreSQL, and MySQL).
2. Update `IntegrationReconnect.tla` (and `IntegrationReconnect.view.mjs` if new actions or states are added) so every action still points to real lines in `packages/server/src/`.
3. Re-run `scripts/run-tlc.sh` and inspect the output with `/statechart`.
4. Confirm every passing invariant still fails if its guarding check in the model is removed.
5. Update **Sync commit** and **Known baseline findings** in this file.

## Scope, bounds, and assumptions

- **Bounded model:** 1 OAuth2 connection, 1 configured integration (`hasConfig = true`), 1 submission/Bull job, 1 delivery worker (covering `refresh()` under its per-connection Redis lock), and at most 1 user `completeAuthorization()` reconnect.
- **Assumed atomic:** single-document/row DB operations (`reconnect`, `updateTokens`, `markNeedsReconnect`, `markConnectionNeedsReconnect`, `claimWaiting`) and Redis `withLock` mutual exclusion between two concurrent `refresh()` calls.
- **Folded into one step:** `resumeConnection()` reads the connection's integrations, then updates each and calls `resendWaiting()`. After a reconnect the model runs it as three steps (read, activate, resend). In the delivery worker's recheck after `markConnectionNeedsReconnect()` it runs as one step (`WorkerRecheckAfterMark`), because it only moves the integration back to `ACTIVE`, and `claimWaiting()` keeps a waiting record from being sent twice.
- **Left out:**
  - Multi-workspace `disconnectConnection()` / provider grant revocation (`integration_revoke` lock).
  - Redis lock expiry mid-refresh (`REFRESH_LOCK_TTL = 30s`) under severe GC pauses or network partitions.
  - `MAX_WAITING_RECORDS` cap overflow and `requeue()` timing out after `RUNNING_JOB_WAIT` (2 minutes).
  - Network/transient provider errors retried by Bull and API-key encryption key rotation.
