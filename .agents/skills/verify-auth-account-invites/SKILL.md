---
name: verify-auth-account-invites
description: "Formally model-check HeyForm's signup, personal workspace invitation consumption, email verification gate, one-time verification codes, email change, and AuthGuard session renewal vs. revocation with TLA+/TLC. Use whenever changing SignUpResolver, JoinTeamResolver, VerifyEmailResolver, UpdateEmailResolver, AuthGuard, AuthService session/verification code logic, or TeamRepository deleteInvitation."
---

# Verify HeyForm Auth, Email Verification, Invites, and Session Revocation

Exhaustively checks every interleaving of concurrent personal workspace invite claims, one-time email verification code uses, unverified-email gates, email changes (`updateEmail`), and `AuthGuard` session renewal vs. `invalidateSessions()` using TLA+ (`AuthAccountInvites.tla`) and TLC.

## Properties checked

- **`PersonalInviteSingleUse`** — A personal workspace invitation code can be claimed by at most one concurrent `signUp` or `joinTeam` request. *Harm prevented:* multiple users hijacking one personal invitation to enter a closed workspace.
- **`VerificationCodeSingleUse`** — A 6-digit email verification code (`verify_email:*`) can succeed at most once across concurrent attempts. *Harm prevented:* replaying a single-use email code.
- **`UnverifiedInviteCannotBypassGate`** — An unverified user who received workspace membership via signup invitation cannot bypass email verification via `updateEmail` (`assertEmailChangeAllowed`) or access protected routes (`AuthGuard`). *Harm prevented:* signing up with a victim's invited email address, swapping to an attacker email, and gaining verified workspace access.
- **`RevokedSessionStaysRevoked`** — Once `updateEmail()` invalidates all sessions in Redis (`DEL sess:<userId>`), a pre-existing session from before the email change cannot resurrect itself in Redis via `AuthGuard` renewal. *Harm prevented:* a stolen or old browser session surviving an account email/password change.
- **`NoDeadlock`** — Every reachable state progresses or reaches a valid settled state.

## Coverage record and sync commit

- **Sync commit:** `2b9eaea5`
- **Covered files and functions:**
  - `packages/server/src/resolver/auth/sign-up.resolver.ts` — `signUp()`, `findInvitation()`
  - `packages/server/src/resolver/team/join-team.resolver.ts` — `joinTeam()`
  - `packages/server/src/resolver/user/verify-email.resolver.ts` — `verifyEmail()`
  - `packages/server/src/resolver/user/update-email.resolver.ts` — `assertEmailChangeAllowed()`, `updateEmail()`
  - `packages/server/src/common/guard/auth.guard.ts` — `isEmailVerificationPending()`, `AuthGuard.canActivate()`
  - `packages/server/src/service/auth.service.ts` — `checkVerificationCode()`, `invalidateSessions()`, `renew()`, `isExpired()`
  - `packages/server/src/repository/team/mongo-team.repository.ts`, `pg-team.repository.ts`, `mysql-team.repository.ts` — `deleteInvitation()`
  - `packages/server/src/service/redis.service.ts` — `hgetdel()`, `hsetIfExists()`, `del()`

Check whether a change touches this verified code before skipping the check:

```sh
git diff --name-only 2b9eaea5 -- \
  packages/server/src/resolver/auth/sign-up.resolver.ts \
  packages/server/src/resolver/team/join-team.resolver.ts \
  packages/server/src/resolver/user/verify-email.resolver.ts \
  packages/server/src/resolver/user/update-email.resolver.ts \
  packages/server/src/common/guard/auth.guard.ts \
  packages/server/src/service/auth.service.ts \
  packages/server/src/service/redis.service.ts \
  packages/server/src/repository/team/
```

Move the sync commit above forward **only** after confirming the model accurately describes the code at the new commit.

## How to run

Run TLC directly with the pinned TLA+ Tools release (`v1.8.0`, SHA-256 verified):

```sh
.agents/skills/verify-auth-account-invites/scripts/run-tlc.sh
```

Read every TLC result with the pstack `/statechart` skill against `AuthAccountInvites.tla`, `AuthAccountInvites.cfg`, and the plain-English view `AuthAccountInvites.view.mjs`. `/statechart` reports each broken invariant as its shortest plain-English step sequence and draws the state transition chart when the check passes.

## Known baseline status (`2b9eaea5`)

- All five invariants (`PersonalInviteSingleUse`, `VerificationCodeSingleUse`, `UnverifiedInviteCannotBypassGate`, `RevokedSessionStaysRevoked`, `NoDeadlock`) **hold** across all 120 reachable states (359 generated, depth 9).
- The prior revoked-session resurrection race was closed by using an atomic Redis Lua script (`RedisService.hsetIfExists`, checking `HEXISTS`) in `AuthService.renew()` and having `AuthGuard` reject the request with `UnauthorizedException` when renewal returns `false` (`eff614f9`). Renewing with a plain `HSET` in the model makes `RevokedSessionStaysRevoked` fail.

## Real bug vs. modeling error

Whenever TLC reports a counterexample:
1. Map every step in the trace back to the exact line in the covered resolvers, guard, or services.
2. Replay the exact interleaving against the real `AuthGuard`, `AuthService`, `UpdateEmailResolver`, `VerifyEmailResolver`, `SignUpResolver`, or `JoinTeamResolver` in a temporary `ts-node` script.
3. If the real code reproduces the violation, keep the finding and report it in code terms.
4. If the real code blocks one of the steps (e.g., via an atomic Lua script or DB check), update `AuthAccountInvites.tla` to match the true atomic step and re-run.

## Updating the model for intended changes

1. Verify each atomic DB/Redis boundary in the changed code (`deleteInvitation`, `hgetdel`, `renew`, `invalidateSessions`, `assertEmailChangeAllowed`).
2. Update `AuthAccountInvites.tla` and `AuthAccountInvites.view.mjs` to reflect the real code.
3. Re-run `scripts/run-tlc.sh` and inspect with `/statechart`.
4. Confirm each passing invariant still fails on a broken variant (e.g., non-atomic `get`+`del` for verification codes or removing `assertEmailChangeAllowed`).
5. Update **Sync commit** and **Known baseline findings** in this file.

## Scope, bounds, and assumptions

- **Bounded model:** 1 personal invitation with 2 concurrent claim attempts, 1 email verification code with 2 concurrent verify attempts, 1 invited unverified user (`VERIFY_USER_EMAIL=true`), 1 email change (`alice` -> `bob`), and 1 in-flight `AuthGuard` request on an older session.
- **Assumed atomic:** Redis Lua `hgetdel` in `checkVerificationCode`, DB `deleteInvitation` returning affected/deleted count, and `invalidateSessions` (`DEL sess:<userId>`).
- **Left out:**
  - Brute-force attempt rate limits (`attemptsCheck` / `VERIFY_EMAIL_RESEND_COOLDOWN` / `VERIFY_EMAIL_RESEND_DAILY_LIMIT`).
  - OIDC / Google / Apple social login provisioning and `oauth_state` / `oauth_transaction` `getdel` flows.
  - Duplicate email signup races (`isDuplicateEmailError`, enforced by DB unique email index).
