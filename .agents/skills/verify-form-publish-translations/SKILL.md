---
name: verify-form-publish-translations
description: "Formally model-check HeyForm's form draft editing, optimistic-version publishing, manual translation edits, and asynchronous TranslateFormQueue jobs with TLA+/TLC. Use whenever changing UpdateFormSchemasResolver, PublishFormResolver, RestApiService form draft/publish methods, FormService updateDraft/publish/saveTranslations/applyTranslationWrite, FormTranslationsResolver, TranslateFormQueue, or FormRepository update/writeTranslations."
---

# Verify HeyForm Form Publish and Translations Protocol

Exhaustively checks every interleaving of concurrent form draft saves, form publishes, human translation edits, and asynchronous AI translation jobs (`TranslateFormQueue`) using TLA+ (`FormPublishTranslations.tla`) and TLC.

## Properties checked

- **`NoStaleDraftSaveOverwrite`** — After one editor saves a draft (`updateFormSchemas`), a concurrent editor holding the pre-save `version` cannot overwrite the draft without reloading. *Harm prevented:* silent loss of another collaborator's or tab's saved draft edits.
- **`NoStalePublishOverwrite`** — After one editor publishes new form fields (`publishForm`), a concurrent editor holding the pre-publish snapshot cannot silently overwrite the published fields or draft without reloading. *Harm prevented:* a stale browser tab, REST API client, or AI agent silently reverting a live published form.
- **`NoManualTranslationOverwriteByAutoJob`** — An in-flight `TranslateFormQueue` job never overwrites a human's manual translation (`updateFormTranslations`) saved for the same source text while the job was running. *Harm prevented:* AI background jobs clobbering curated human translations.
- **`PublicTranslationMatchesPublishedText`** — The public form payload (`getPublicTranslations`) never serves a translation whose recorded `_source` differs from the currently published field text. *Harm prevented:* respondents seeing stale translations for questions whose text already changed.
- **`NoDeadlock`** — Every reachable state progresses or reaches a valid settled state.

## Coverage record and sync commit

- **Sync commit:** `2b9eaea5`
- **Covered files and functions:**
  - `packages/server/src/resolver/form/update-form-schemas.resolver.ts` — `updateFormSchemas()`
  - `packages/server/src/resolver/form/publish-form.resolver.ts` — `publishForm()`
  - `packages/server/src/rest-api/rest-api.service.ts` — `updateFormDrafts()`, `publishForm()`. The builder Agent's `publish_form` (`agent/builder-tools.ts`, `publishSaved()`) reads the stored draft and its `version`, then calls `publishForm()` with them, so it is one more editor that loads and publishes at once.
  - `packages/server/src/service/form.service.ts` — `updateDraft()`, `publish()`, `saveTranslations()`, `applyTranslationWrite()`, `findPublicForm()`
  - `packages/server/src/resolver/form/form-translations.resolver.ts` — `updateFormTranslations()`
  - `packages/server/src/queue/translate-form.queue.ts` — `TranslateFormQueue.process()`
  - `packages/server/src/repository/form/mongo-form.repository.ts`, `pg-form.repository.ts`, `mysql-form.repository.ts` — `update()`, `writeTranslations()`
  - `packages/server/src/utils/translation.ts` — `getConditionalTranslationWrites()`, `getOutdatedTranslationUpdates()`, `getPublicTranslations()`

Check whether a change touches this verified code before skipping the check:

```sh
git diff --name-only 2b9eaea5 -- \
  packages/server/src/resolver/form/update-form-schemas.resolver.ts \
  packages/server/src/resolver/form/publish-form.resolver.ts \
  packages/server/src/resolver/form/form-translations.resolver.ts \
  packages/server/src/service/form.service.ts \
  packages/server/src/queue/translate-form.queue.ts \
  packages/server/src/repository/form/ \
  packages/server/src/utils/translation.ts \
  packages/server/src/rest-api/rest-api.service.ts \
  packages/server/src/agent/builder-tools.ts
```

Move the sync commit above forward **only** after confirming the model accurately describes the code at the new commit.

## How to run

Run TLC directly with the pinned TLA+ Tools release (`v1.8.0`, SHA-256 verified):

```sh
.agents/skills/verify-form-publish-translations/scripts/run-tlc.sh
```

Read every TLC result with the pstack `/statechart` skill against `FormPublishTranslations.tla`, `FormPublishTranslations.cfg`, and the plain-English view `FormPublishTranslations.view.mjs`. `/statechart` reports each broken invariant as its shortest plain-English step sequence and draws the state transition chart when the check passes.

## Known baseline status (`2b9eaea5`)

- All five invariants (`NoStaleDraftSaveOverwrite`, `NoStalePublishOverwrite`, `NoManualTranslationOverwriteByAutoJob`, `PublicTranslationMatchesPublishedText`, `NoDeadlock`) **hold** across all 488 reachable states (881 generated, depth 8).
- The prior stale-publish overwrite race was closed by incrementing `version: draft.version + 1` in `FormService.publish()` (and updating `RestApiService.publishForm()` and Builder `NavBar.tsx` to advance to the incremented version) (`9d909e8f`). Publishing without the bump in the model makes `NoStalePublishOverwrite` fail.

## Real bug vs. modeling error

Whenever TLC reports a counterexample:
1. Map every step in the trace to its corresponding resolver/service/repository line.
2. Replay the exact step sequence against the real `PublishFormResolver`, `UpdateFormSchemasResolver`, `FormService`, and `TranslateFormQueue` classes in a temporary `ts-node` script.
3. If the replay reproduces the violation in real code, keep the finding and report it in code terms.
4. If the real code rejects one of the steps (e.g., via a new version bump or lock), update `FormPublishTranslations.tla` to match the real atomic transitions and re-run.

## Updating the model for intended changes

1. Inspect each modified function in the coverage record for its exact atomic DB preconditions and updates across MongoDB, PostgreSQL, and MySQL.
2. Update `FormPublishTranslations.tla` and `FormPublishTranslations.view.mjs` to match.
3. Re-run `scripts/run-tlc.sh` and inspect with `/statechart`.
4. Verify each passing invariant still fails on a broken variant (e.g., dropping `expectedVersion` in `updateDraft` or conditional `expected` matching in `writeTranslations`).
5. Update **Sync commit** and **Known baseline findings** in this file.

## Scope, bounds, and assumptions

- **Bounded model:** 1 form with 1 translatable text field, 1 target language, 2 concurrent editors (at most 1 load + 1 draft save or publish each), 1 human manual translation save, and 1 async `TranslateFormQueue` job.
- **Assumed atomic:** single-form `FormRepository.update()` with `expectedVersion`, single-path `FormRepository.writeTranslations()` conditional CAS, and `getPublicTranslations()` source-matching projection.
- **Left out:**
  - Multi-chunk partial AI failures and streaming SSE translations (`streamMissingTranslations`).
  - Legacy pre-`_source` translations (which `getOutdatedTranslationUpdates` clears on publish).
  - Trash/restore transitions (`FormStatusEnum.TRASH`) and per-user/team Redis translation rate-limit budgets (`reserveTranslations`).
