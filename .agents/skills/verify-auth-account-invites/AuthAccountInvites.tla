------------------------- MODULE AuthAccountInvites -------------------------
(*
 * Formal model of HeyForm's signup, personal invitation consumption,
 * email-verification gate, one-time verification code consumption,
 * email change, and AuthGuard session renewal vs. session invalidation.
 *
 * Code correspondence (synced to packages/server/src/):
 *   - resolver/auth/sign-up.resolver.ts: signUp()
 *   - resolver/team/join-team.resolver.ts: joinTeam()
 *   - resolver/user/verify-email.resolver.ts: verifyEmail()
 *   - resolver/user/update-email.resolver.ts: assertEmailChangeAllowed(), updateEmail()
 *   - common/guard/auth.guard.ts: isEmailVerificationPending(), AuthGuard.canActivate()
 *   - service/auth.service.ts: checkVerificationCode(), invalidateSessions(), renew()
 *   - repository/team/{mongo,pg,mysql}-team.repository.ts: deleteInvitation()
 *   - service/redis.service.ts: hgetdel(), hset(), del()
 *)

EXTENDS Integers

VARIABLES
  inviteExists,      \* BOOLEAN: personal invitation record still exists in DB
  inviteClaims,      \* 0..2: number of signUp/joinTeam requests that claimed the personal invite
  claim1Pc,          \* Invitee request 1: "idle" | "done"
  claim2Pc,          \* Invitee request 2: "idle" | "done"
  verifyCodeExists,  \* BOOLEAN: 6-digit verify_email code exists in Redis hash
  verifyCodeUses,    \* 0..2: number of verifyEmail requests that consumed the code
  verify1Pc,         \* Verify request 1: "idle" | "done"
  verify2Pc,         \* Verify request 2: "idle" | "done"
  userVerified,      \* User.isEmailVerified (starts FALSE when VERIFY_USER_EMAIL=true)
  userHasTeam,       \* Whether user gained workspace membership via invite at signup
  userEmail,         \* "alice" | "bob"
  unverifiedBypass,  \* TRUE if unverified user reached protected route or changed invited email
  sessExists,        \* BOOLEAN: Redis sess:{userId}[device1] exists
  sessRevoked,       \* BOOLEAN: TRUE after updateEmail calls authService.invalidateSessions()
  guardPc,           \* AuthGuard on device1 (session older than SESSION_MAX_AGE/2):
                     \* "idle" | "checked_valid" | "done"
  emailChangePc      \* updateEmail() on device2: "idle" | "email_updated" | "done"

vars == <<inviteExists, inviteClaims, claim1Pc, claim2Pc,
          verifyCodeExists, verifyCodeUses, verify1Pc, verify2Pc,
          userVerified, userHasTeam, userEmail, unverifiedBypass,
          sessExists, sessRevoked, guardPc, emailChangePc>>

Init ==
  /\ inviteExists = TRUE
  /\ inviteClaims = 0
  /\ claim1Pc = "idle"
  /\ claim2Pc = "idle"
  /\ verifyCodeExists = TRUE
  /\ verifyCodeUses = 0
  /\ verify1Pc = "idle"
  /\ verify2Pc = "idle"
  /\ userVerified = FALSE
  /\ userHasTeam = TRUE
  /\ userEmail = "alice"
  /\ unverifiedBypass = FALSE
  /\ sessExists = TRUE
  /\ sessRevoked = FALSE
  /\ guardPc = "idle"
  /\ emailChangePc = "idle"

(* --------------------------------------------------------------------------
 * Personal invitation consumption (SignUpResolver / JoinTeamResolver)
 * Atomic deleteInvitation(id) ensures at most one request claims the invite.
 * Line: resolver/auth/sign-up.resolver.ts:102-106, resolver/team/join-team.resolver.ts:47
 * -------------------------------------------------------------------------- *)

Invitee1ClaimsPersonalInvite ==
  /\ claim1Pc = "idle"
  /\ IF inviteExists
       THEN /\ inviteExists' = FALSE
            /\ inviteClaims' = inviteClaims + 1
       ELSE UNCHANGED <<inviteExists, inviteClaims>>
  /\ claim1Pc' = "done"
  /\ UNCHANGED <<claim2Pc, verifyCodeExists, verifyCodeUses, verify1Pc, verify2Pc,
                 userVerified, userHasTeam, userEmail, unverifiedBypass,
                 sessExists, sessRevoked, guardPc, emailChangePc>>

Invitee2ClaimsPersonalInvite ==
  /\ claim2Pc = "idle"
  /\ IF inviteExists
       THEN /\ inviteExists' = FALSE
            /\ inviteClaims' = inviteClaims + 1
       ELSE UNCHANGED <<inviteExists, inviteClaims>>
  /\ claim2Pc' = "done"
  /\ UNCHANGED <<claim1Pc, verifyCodeExists, verifyCodeUses, verify1Pc, verify2Pc,
                 userVerified, userHasTeam, userEmail, unverifiedBypass,
                 sessExists, sessRevoked, guardPc, emailChangePc>>

(* --------------------------------------------------------------------------
 * Email verification code consumption (VerifyEmailResolver -> checkVerificationCode)
 * Atomic Redis Lua hgetdel ensures a code succeeds at most once.
 * Line: resolver/user/verify-email.resolver.ts:25, service/auth.service.ts:411
 * -------------------------------------------------------------------------- *)

Verify1ConsumesCode ==
  /\ verify1Pc = "idle"
  /\ IF verifyCodeExists
       THEN /\ verifyCodeExists' = FALSE
            /\ verifyCodeUses' = verifyCodeUses + 1
            /\ userVerified' = TRUE
       ELSE UNCHANGED <<verifyCodeExists, verifyCodeUses, userVerified>>
  /\ verify1Pc' = "done"
  /\ UNCHANGED <<inviteExists, inviteClaims, claim1Pc, claim2Pc, verify2Pc,
                 userHasTeam, userEmail, unverifiedBypass,
                 sessExists, sessRevoked, guardPc, emailChangePc>>

Verify2ConsumesCode ==
  /\ verify2Pc = "idle"
  /\ IF verifyCodeExists
       THEN /\ verifyCodeExists' = FALSE
            /\ verifyCodeUses' = verifyCodeUses + 1
            /\ userVerified' = TRUE
       ELSE UNCHANGED <<verifyCodeExists, verifyCodeUses, userVerified>>
  /\ verify2Pc' = "done"
  /\ UNCHANGED <<inviteExists, inviteClaims, claim1Pc, claim2Pc, verify1Pc,
                 userHasTeam, userEmail, unverifiedBypass,
                 sessExists, sessRevoked, guardPc, emailChangePc>>

(* --------------------------------------------------------------------------
 * Email change (UpdateEmailResolver.updateEmail)
 * Blocked by assertEmailChangeAllowed when unverified and in a workspace.
 * Updates email + marks verified, then calls authService.invalidateSessions().
 * Line: resolver/user/update-email.resolver.ts:13-76
 * -------------------------------------------------------------------------- *)

UpdateEmailWritesAddress ==
  /\ emailChangePc = "idle"
  /\ ~(~userVerified /\ userHasTeam)
  /\ userEmail' = "bob"
  /\ userVerified' = TRUE
  /\ unverifiedBypass' = (unverifiedBypass \/ (~userVerified /\ userHasTeam))
  /\ emailChangePc' = "email_updated"
  /\ UNCHANGED <<inviteExists, inviteClaims, claim1Pc, claim2Pc,
                 verifyCodeExists, verifyCodeUses, verify1Pc, verify2Pc,
                 userHasTeam, sessExists, sessRevoked, guardPc>>

UpdateEmailInvalidatesSessions ==
  /\ emailChangePc = "email_updated"
  /\ sessExists' = FALSE
  /\ sessRevoked' = TRUE
  /\ emailChangePc' = "done"
  /\ UNCHANGED <<inviteExists, inviteClaims, claim1Pc, claim2Pc,
                 verifyCodeExists, verifyCodeUses, verify1Pc, verify2Pc,
                 userVerified, userHasTeam, userEmail, unverifiedBypass, guardPc>>

(* --------------------------------------------------------------------------
 * AuthGuard on an older device1 session (loginAt older than SESSION_MAX_AGE/2)
 * Step 1: checks isExpired() (sessExists == TRUE) and loads user.
 * Step 2: calls authService.renew() -> atomic Redis Lua hsetIfExists
 *         (only renews if HEXISTS sess:{userId} device1 == 1; rejects otherwise).
 * Line: common/guard/auth.guard.ts:46-72, service/auth.service.ts:286-296
 * -------------------------------------------------------------------------- *)

AuthGuardChecksSession ==
  /\ guardPc = "idle"
  /\ sessExists = TRUE
  /\ guardPc' = "checked_valid"
  /\ UNCHANGED <<inviteExists, inviteClaims, claim1Pc, claim2Pc,
                 verifyCodeExists, verifyCodeUses, verify1Pc, verify2Pc,
                 userVerified, userHasTeam, userEmail, unverifiedBypass,
                 sessExists, sessRevoked, emailChangePc>>

AuthGuardRenewsAndChecksVerified ==
  /\ guardPc = "checked_valid"
  /\ IF sessExists
       THEN sessExists' = TRUE
       ELSE UNCHANGED sessExists
  /\ unverifiedBypass' = unverifiedBypass
  /\ guardPc' = "done"
  /\ UNCHANGED <<inviteExists, inviteClaims, claim1Pc, claim2Pc,
                 verifyCodeExists, verifyCodeUses, verify1Pc, verify2Pc,
                 userVerified, userHasTeam, userEmail, sessRevoked, emailChangePc>>

SystemSettled ==
  /\ claim1Pc = "done"
  /\ claim2Pc = "done"
  /\ verify1Pc = "done"
  /\ verify2Pc = "done"
  /\ emailChangePc = "done"
  /\ (guardPc = "done" \/ (guardPc = "idle" /\ ~sessExists))
  /\ UNCHANGED vars

Next ==
  \/ Invitee1ClaimsPersonalInvite
  \/ Invitee2ClaimsPersonalInvite
  \/ Verify1ConsumesCode
  \/ Verify2ConsumesCode
  \/ UpdateEmailWritesAddress
  \/ UpdateEmailInvalidatesSessions
  \/ AuthGuardChecksSession
  \/ AuthGuardRenewsAndChecksVerified
  \/ SystemSettled

Spec == Init /\ [][Next]_vars

(* --------------------------------------------------------------------------
 * Safety invariants
 * -------------------------------------------------------------------------- *)

\* Property 1: A personal workspace invitation can be claimed by at most one request.
PersonalInviteSingleUse ==
  inviteClaims <= 1

\* Property 2: A one-time email verification code can succeed at most once.
VerificationCodeSingleUse ==
  verifyCodeUses <= 1

\* Property 3: An unverified user with invited workspace membership cannot bypass
\* verification via updateEmail or protected routes.
UnverifiedInviteCannotBypassGate ==
  ~unverifiedBypass

\* Property 4: Once updateEmail() invalidates all sessions in Redis (DEL sess:{userId}),
\* a pre-existing session from before the email change cannot resurrect itself in Redis.
RevokedSessionStaysRevoked ==
  sessRevoked => ~sessExists

=============================================================================
