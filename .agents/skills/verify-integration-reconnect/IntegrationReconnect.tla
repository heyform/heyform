------------------------- MODULE IntegrationReconnect -------------------------
(*
 * Formal model of HeyForm's OAuth2 integration token refresh, user reconnect,
 * and Bull delivery hold/resend protocol.
 *
 * Code correspondence (synced to packages/server/src/):
 *   - service/integration-auth.service.ts:
 *       refresh(), connectionNeedsReconnect(), completeAuthorization(),
 *       resumeConnection()
 *   - service/integration.service.ts:
 *       holdForReconnect(), resendIfActive(), resendWaiting(), requeue()
 *   - queue/integration-queue.ts:
 *       IntegrationQueue.process(), IntegrationQueue.recordFailure()
 *   - repository/integration/{mongo,pg,mysql}-{connection,integration}.repository.ts:
 *       reconnect(), updateTokens(), markNeedsReconnect(),
 *       markConnectionNeedsReconnect(), claimWaiting()
 *)

EXTENDS Integers

VARIABLES
  connStatus,    \* "active" | "needs_reconnect" (IntegrationConnection.status)
  tokenVersion,  \* 1..3 (IntegrationConnection.tokenVersion)
  tokensState,   \* "expired_v1" | "refreshed_v1" | "reconnected"
  integStatus,   \* "active" | "needs_reconnect" (Integration.status, configured)
  waiting,       \* BOOLEAN: whether a WAITING IntegrationRecord exists
  jobState,      \* "queued" | "active" | "failed" | "completed"
  workerPc,      \* Delivery worker step inside IntegrationQueue / refresh()
  wReadVer,      \* Snapshot of connection.tokenVersion read in refresh()
  reconnPc       \* User OAuth2 reconnect step inside completeAuthorization()

vars == <<connStatus, tokenVersion, tokensState, integStatus, waiting,
          jobState, workerPc, wReadVer, reconnPc>>

Init ==
  /\ connStatus = "active"
  /\ tokenVersion = 1
  /\ tokensState = "expired_v1"
  /\ integStatus = "active"
  /\ waiting = FALSE
  /\ jobState = "queued"
  /\ workerPc = "idle"
  /\ wReadVer = 0
  /\ reconnPc = "idle"

(* --------------------------------------------------------------------------
 * Delivery worker (IntegrationQueue.process + IntegrationAuthService.refresh)
 * -------------------------------------------------------------------------- *)

\* IntegrationQueue.process() picks up the queued job and checks integration.status.
\* Line: queue/integration-queue.ts (process)
WorkerPickJobActive ==
  /\ workerPc \in {"idle", "done"}
  /\ jobState = "queued"
  /\ integStatus = "active"
  /\ jobState' = "active"
  /\ workerPc' = "refresh_read"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, wReadVer, reconnPc>>

\* IntegrationQueue.process() sees integration.status == NEEDS_RECONNECT and throws
\* IntegrationAuthError(needsReconnect = true) without calling refresh().
\* Line: queue/integration-queue.ts (process)
WorkerPickJobNeedsReconnect ==
  /\ workerPc \in {"idle", "done"}
  /\ jobState = "queued"
  /\ integStatus = "needs_reconnect"
  /\ jobState' = "active"
  /\ workerPc' = "hold"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, wReadVer, reconnPc>>

\* Inside refresh() under integration_connection_refresh lock: reads connection.
\* If connection is already NEEDS_RECONNECT, throws IntegrationAuthError(needsReconnect = true).
\* Line: service/integration-auth.service.ts (refresh)
WorkerRefreshSeesNeedsReconnect ==
  /\ workerPc = "refresh_read"
  /\ connStatus = "needs_reconnect"
  /\ workerPc' = "hold"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, jobState, wReadVer, reconnPc>>

\* Inside refresh(): tokens are already fresh (refreshed or reconnected), so delivery succeeds.
\* Line: service/integration-auth.service.ts (refresh) + queue/integration-queue.ts (process)
WorkerDeliverWithFreshToken ==
  /\ workerPc = "refresh_read"
  /\ connStatus = "active"
  /\ tokensState \in {"refreshed_v1", "reconnected"}
  /\ jobState' = "completed"
  /\ workerPc' = "done"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, wReadVer, reconnPc>>

\* Inside refresh(): tokens are expired; snapshot tokenVersion and call provider requestToken().
\* Line: service/integration-auth.service.ts (refresh -> requestToken)
WorkerStartProviderRefresh ==
  /\ workerPc = "refresh_read"
  /\ connStatus = "active"
  /\ tokensState = "expired_v1"
  /\ wReadVer' = tokenVersion
  /\ workerPc' = "provider_call"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, jobState, reconnPc>>

\* Provider accepts refresh_token; next step calls connectionService.updateTokens(id, wReadVer, ...).
\* Line: service/integration-auth.service.ts (refresh -> updateTokens)
ProviderRefreshSucceeds ==
  /\ workerPc = "provider_call"
  /\ workerPc' = "save_tokens"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, jobState, wReadVer, reconnPc>>

\* connectionService.updateTokens(id, wReadVer, refreshed):
\* Stores refreshed tokens only if tokenVersion == wReadVer, then completes delivery.
\* Line: repository/integration/*-connection.repository.ts (updateTokens)
WorkerSaveRefreshedTokens ==
  /\ workerPc = "save_tokens"
  /\ IF tokenVersion = wReadVer
       THEN /\ tokensState' = "refreshed_v1"
            /\ tokenVersion' = tokenVersion + 1
       ELSE UNCHANGED <<tokensState, tokenVersion>>
  /\ jobState' = "completed"
  /\ workerPc' = "done"
  /\ UNCHANGED <<connStatus, integStatus, waiting, wReadVer, reconnPc>>

\* Provider rejects refresh_token with invalid_grant.
\* Line: service/integration-auth.service.ts (refresh catch OAuth2TokenError invalid_grant)
ProviderInvalidGrant ==
  /\ workerPc = "provider_call"
  /\ workerPc' = "recheck_latest"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, jobState, wReadVer, reconnPc>>

\* Re-reads latest connection after invalid_grant: if tokenVersion changed (user reconnected)
\* and tokens are fresh, uses the new token and delivers.
\* Line: service/integration-auth.service.ts (refresh invalid_grant re-read)
WorkerRecheckFindsReconnect ==
  /\ workerPc = "recheck_latest"
  /\ tokenVersion # wReadVer
  /\ tokensState \in {"refreshed_v1", "reconnected"}
  /\ jobState' = "completed"
  /\ workerPc' = "done"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, wReadVer, reconnPc>>

\* Re-reads latest connection after invalid_grant: tokenVersion unchanged, proceeds to
\* connectionNeedsReconnect().
\* Line: service/integration-auth.service.ts (refresh -> connectionNeedsReconnect)
WorkerRecheckStillStale ==
  /\ workerPc = "recheck_latest"
  /\ tokenVersion = wReadVer
  /\ workerPc' = "mark_conn"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, jobState, wReadVer, reconnPc>>

\* connectionService.markNeedsReconnect(id, wReadVer, reason):
\* Atomically sets connStatus = "needs_reconnect" only if tokenVersion == wReadVer
\* (and status wasn't already needs_reconnect). Does NOT increment tokenVersion.
\* Line: repository/integration/*-connection.repository.ts (markNeedsReconnect)
WorkerMarkConnNeedsReconnect ==
  /\ workerPc = "mark_conn"
  /\ IF tokenVersion = wReadVer /\ connStatus # "needs_reconnect"
       THEN /\ connStatus' = "needs_reconnect"
            /\ workerPc' = "mark_integ"
       ELSE /\ UNCHANGED connStatus
            /\ workerPc' = "hold"
  /\ UNCHANGED <<tokenVersion, tokensState, integStatus, waiting, jobState, wReadVer, reconnPc>>

\* integrationService.markConnectionNeedsReconnect(id):
\* Separate DB call updating active integrations for connectionId -> needs_reconnect,
\* followed by a re-check of the connection in connectionNeedsReconnect().
\* Line: service/integration-auth.service.ts (connectionNeedsReconnect)
\*       repository/integration/*-integration.repository.ts (markConnectionNeedsReconnect)
WorkerMarkIntegNeedsReconnect ==
  /\ workerPc = "mark_integ"
  /\ integStatus' = IF integStatus = "active" THEN "needs_reconnect" ELSE integStatus
  /\ workerPc' = "recheck_after_mark"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, waiting, jobState, wReadVer, reconnPc>>

\* Re-reads connection after markConnectionNeedsReconnect(): if a concurrent reconnect
\* bumped tokenVersion and set connStatus = "active", calls resumeConnection() to restore
\* integration.status = ACTIVE before throwing IntegrationAuthError.
\* Line: service/integration-auth.service.ts (connectionNeedsReconnect post-mark check)
WorkerRecheckAfterMark ==
  /\ workerPc = "recheck_after_mark"
  /\ IF tokenVersion # wReadVer /\ connStatus = "active"
       THEN /\ integStatus' = "active"
            /\ IF waiting /\ jobState # "active"
                 THEN /\ waiting' = FALSE
                      /\ jobState' = IF jobState = "failed" THEN "queued" ELSE jobState
                 ELSE UNCHANGED <<waiting, jobState>>
       ELSE UNCHANGED <<integStatus, waiting, jobState>>
  /\ workerPc' = "hold"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, wReadVer, reconnPc>>

\* IntegrationQueue.process() catches IntegrationAuthError(needsReconnect=true),
\* calls holdForReconnect(..., resendIfActive = false), discards job, and throws -> job fails.
\* Line: queue/integration-queue.ts (process catch) + service/integration.service.ts (holdForReconnect)
WorkerHoldAndFail ==
  /\ workerPc = "hold"
  /\ waiting' = TRUE
  /\ jobState' = "failed"
  /\ workerPc' = "on_failed"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, wReadVer, reconnPc>>

\* IntegrationQueue.recordFailure() runs resendIfActive(integrationId).
\* If integration is ACTIVE and a waiting record exists, claims it and requeues the failed job.
\* Line: queue/integration-queue.ts (recordFailure) + service/integration.service.ts (resendIfActive)
WorkerOnFailedResendIfActive ==
  /\ workerPc = "on_failed"
  /\ IF integStatus = "active" /\ waiting
       THEN /\ waiting' = FALSE
            /\ jobState' = "queued"
       ELSE UNCHANGED <<waiting, jobState>>
  /\ workerPc' = "done"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, wReadVer, reconnPc>>

(* --------------------------------------------------------------------------
 * Workspace user reconnecting OAuth2 account (completeAuthorization + resumeConnection)
 * Runs WITHOUT acquiring integration_connection_refresh lock.
 * -------------------------------------------------------------------------- *)

\* completeAuthorization() calls connectionService.reconnect(id, fields):
\* Atomically writes fresh tokens, sets connStatus = "active", and increments tokenVersion.
\* Line: service/integration-auth.service.ts (completeAuthorization)
\*       repository/integration/*-connection.repository.ts (reconnect)
UserReconnectAccount ==
  /\ reconnPc = "idle"
  /\ connStatus' = "active"
  /\ tokenVersion' = tokenVersion + 1
  /\ tokensState' = "reconnected"
  /\ reconnPc' = "resume_read"
  /\ UNCHANGED <<integStatus, waiting, jobState, workerPc, wReadVer>>

\* resumeConnection() reads integrations for the connection.
\* If integration is NEEDS_RECONNECT, flips it back to ACTIVE; otherwise goes straight to resendWaiting.
\* Line: service/integration-auth.service.ts (resumeConnection)
UserResumeReadIntegration ==
  /\ reconnPc = "resume_read"
  /\ reconnPc' = IF integStatus = "needs_reconnect" THEN "resume_activate" ELSE "resume_resend"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, waiting, jobState, workerPc, wReadVer>>

\* resumeConnection() updates integration.status = ACTIVE.
\* Line: service/integration-auth.service.ts (resumeConnection -> integrationService.update)
UserResumeActivateIntegration ==
  /\ reconnPc = "resume_activate"
  /\ integStatus' = "active"
  /\ reconnPc' = "resume_resend"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, waiting, jobState, workerPc, wReadVer>>

\* resumeConnection() runs resendWaiting():
\* If nothing is waiting, finishes. If waiting and job is not active, claims waiting and requeues.
\* (If job is active, requeue() waits for it to finish before removing and re-adding.)
\* Line: service/integration.service.ts (resendWaiting -> claimWaiting -> requeue)
UserResumeResendWaiting ==
  /\ reconnPc = "resume_resend"
  /\ IF ~waiting
       THEN /\ reconnPc' = "done"
            /\ UNCHANGED <<waiting, jobState>>
       ELSE /\ jobState # "active"
            /\ waiting' = FALSE
            /\ jobState' = IF jobState = "failed" THEN "queued" ELSE jobState
            /\ reconnPc' = "done"
  /\ UNCHANGED <<connStatus, tokenVersion, tokensState, integStatus, workerPc, wReadVer>>

\* Valid quiescent end state (no work queued, no worker or reconnect in flight).
SystemQuiescent ==
  /\ workerPc \in {"idle", "done"}
  /\ reconnPc \in {"idle", "done"}
  /\ jobState # "queued"
  /\ UNCHANGED vars

Next ==
  \/ WorkerPickJobActive
  \/ WorkerPickJobNeedsReconnect
  \/ WorkerRefreshSeesNeedsReconnect
  \/ WorkerDeliverWithFreshToken
  \/ WorkerStartProviderRefresh
  \/ ProviderRefreshSucceeds
  \/ WorkerSaveRefreshedTokens
  \/ ProviderInvalidGrant
  \/ WorkerRecheckFindsReconnect
  \/ WorkerRecheckStillStale
  \/ WorkerMarkConnNeedsReconnect
  \/ WorkerMarkIntegNeedsReconnect
  \/ WorkerRecheckAfterMark
  \/ WorkerHoldAndFail
  \/ WorkerOnFailedResendIfActive
  \/ UserReconnectAccount
  \/ UserResumeReadIntegration
  \/ UserResumeActivateIntegration
  \/ UserResumeResendWaiting
  \/ SystemQuiescent

Spec == Init /\ [][Next]_vars

(* --------------------------------------------------------------------------
 * Safety invariants
 * -------------------------------------------------------------------------- *)

Quiescent ==
  /\ workerPc \in {"idle", "done"}
  /\ reconnPc \in {"idle", "done"}
  /\ jobState # "queued"

\* Property 1: A refresh started before a user reconnect never overwrites the
\* freshly reconnected tokens (enforced by tokenVersion CAS in updateTokens).
NoStaleTokenOverwrite ==
  (reconnPc # "idle") => (tokensState = "reconnected")

\* Property 2: Once operations settle, an ACTIVE OAuth2 connection never leaves
\* its configured integration stuck in NEEDS_RECONNECT.
ActiveConnectionHasActiveIntegration ==
  (Quiescent /\ connStatus = "active") => (integStatus = "active")

\* Property 3: Once operations settle, an ACTIVE OAuth2 connection never leaves
\* a submission stranded in WAITING without a queued or active delivery job.
NoStrandedWaitingSubmissions ==
  (Quiescent /\ connStatus = "active") => (~waiting)

=============================================================================
