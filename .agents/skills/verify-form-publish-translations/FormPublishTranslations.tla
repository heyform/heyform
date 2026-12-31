---------------------- MODULE FormPublishTranslations ----------------------
(*
 * Formal model of HeyForm's form draft editing, optimistic-version publishing,
 * manual translation edits, and asynchronous TranslateFormQueue jobs.
 *
 * Code correspondence (synced to packages/server/src/):
 *   - resolver/form/update-form-schemas.resolver.ts: updateFormSchemas()
 *   - resolver/form/publish-form.resolver.ts: publishForm()
 *   - rest-api/rest-api.service.ts: updateFormDrafts(), publishForm()
 *   - service/form.service.ts: updateDraft(), publish(), saveTranslations(),
 *       applyTranslationWrite(), findPublicForm()
 *   - resolver/form/form-translations.resolver.ts: updateFormTranslations()
 *   - queue/translate-form.queue.ts: TranslateFormQueue.process()
 *   - repository/form/{mongo,pg,mysql}-form.repository.ts:
 *       update(), writeTranslations()
 *   - utils/translation.ts: getConditionalTranslationWrites(),
 *       getOutdatedTranslationUpdates(), getPublicTranslations()
 *)

EXTENDS Integers

VARIABLES
  version,         \* Form.version starts at 0 and advances on both updateDraft and publish
  draftText,       \* Latest draft text ("T0" | "TA" | "TB")
  pubText,         \* Published text ("T0" | "TA" | "TB")
  transKind,       \* Stored translation origin ("none" | "auto" | "manual")
  transSource,     \* Stored _source text ("none" | "T0" | "TA" | "TB")
  editorAPc,       \* "idle" | "loaded" | "done"
  editorAVer,      \* Snapshot version loaded by Editor A
  editorBPc,       \* "idle" | "loaded" | "done"
  editorBVer,      \* Snapshot version loaded by Editor B
  staleDraftHit,   \* TRUE if a write succeeded while holding a stale pre-draft-save snapshot
  stalePubHit,     \* TRUE if a write succeeded while holding a stale pre-publish snapshot
  draftEpoch,      \* Increments on every draft save (independent of version)
  pubEpoch,        \* Increments on every publish (independent of version)
  editorADraftEp,  \* draftEpoch when Editor A loaded
  editorAPubEp,    \* pubEpoch when Editor A loaded
  editorBDraftEp,  \* draftEpoch when Editor B loaded
  editorBPubEp,    \* pubEpoch when Editor B loaded
  manualPc,        \* Human translator: "idle" | "done"
  autoPc,          \* TranslateFormQueue worker: "idle" | "translating" | "done"
  autoReadText,    \* Latest text read by TranslateFormQueue
  autoSnapKind,    \* Snapshot transKind read by TranslateFormQueue before AI call
  autoSnapSource,  \* Snapshot transSource read by TranslateFormQueue before AI call
  manualClobbered  \* TRUE if TranslateFormQueue overwrote a concurrent manual translation

vars == <<version, draftText, pubText, transKind, transSource,
          editorAPc, editorAVer, editorBPc, editorBVer,
          staleDraftHit, stalePubHit, draftEpoch, pubEpoch,
          editorADraftEp, editorAPubEp, editorBDraftEp, editorBPubEp,
          manualPc, autoPc, autoReadText, autoSnapKind, autoSnapSource,
          manualClobbered>>

Init ==
  /\ version = 0
  /\ draftText = "T0"
  /\ pubText = "T0"
  /\ transKind = "none"
  /\ transSource = "none"
  /\ editorAPc = "idle"
  /\ editorAVer = 0
  /\ editorBPc = "idle"
  /\ editorBVer = 0
  /\ staleDraftHit = FALSE
  /\ stalePubHit = FALSE
  /\ draftEpoch = 0
  /\ pubEpoch = 0
  /\ editorADraftEp = 0
  /\ editorAPubEp = 0
  /\ editorBDraftEp = 0
  /\ editorBPubEp = 0
  /\ manualPc = "idle"
  /\ autoPc = "idle"
  /\ autoReadText = "none"
  /\ autoSnapKind = "none"
  /\ autoSnapSource = "none"
  /\ manualClobbered = FALSE

(* --------------------------------------------------------------------------
 * Concurrent editors loading the form
 * -------------------------------------------------------------------------- *)

EditorALoadsForm ==
  /\ editorAPc = "idle"
  /\ editorAPc' = "loaded"
  /\ editorAVer' = version
  /\ editorADraftEp' = draftEpoch
  /\ editorAPubEp' = pubEpoch
  /\ UNCHANGED <<version, draftText, pubText, transKind, transSource,
                 editorBPc, editorBVer, staleDraftHit, stalePubHit,
                 draftEpoch, pubEpoch, editorBDraftEp, editorBPubEp, manualPc,
                 autoPc, autoReadText, autoSnapKind, autoSnapSource, manualClobbered>>

EditorBLoadsForm ==
  /\ editorBPc = "idle"
  /\ editorBPc' = "loaded"
  /\ editorBVer' = version
  /\ editorBDraftEp' = draftEpoch
  /\ editorBPubEp' = pubEpoch
  /\ UNCHANGED <<version, draftText, pubText, transKind, transSource,
                 editorAPc, editorAVer, staleDraftHit, stalePubHit,
                 draftEpoch, pubEpoch, editorADraftEp, editorAPubEp, manualPc,
                 autoPc, autoReadText, autoSnapKind, autoSnapSource, manualClobbered>>

(* --------------------------------------------------------------------------
 * Draft save: UpdateFormSchemasResolver.updateFormSchemas() -> FormService.updateDraft()
 * Checks expectedVersion == form.version and increments version to expectedVersion + 1.
 * -------------------------------------------------------------------------- *)

EditorASavesDraft ==
  /\ editorAPc = "loaded"
  /\ IF version = editorAVer
       THEN /\ draftText' = "TA"
            /\ version' = editorAVer + 1
            /\ draftEpoch' = draftEpoch + 1
            /\ staleDraftHit' = (staleDraftHit \/ (editorADraftEp < draftEpoch))
            /\ stalePubHit' = (stalePubHit \/ (editorAPubEp < pubEpoch))
       ELSE /\ UNCHANGED <<draftText, version, draftEpoch, staleDraftHit, stalePubHit>>
  /\ editorAPc' = "done"
  /\ UNCHANGED <<pubText, transKind, transSource, editorAVer, editorBPc, editorBVer,
                 pubEpoch, editorADraftEp, editorAPubEp, editorBDraftEp, editorBPubEp,
                 manualPc, autoPc, autoReadText, autoSnapKind, autoSnapSource, manualClobbered>>

EditorBSavesDraft ==
  /\ editorBPc = "loaded"
  /\ IF version = editorBVer
       THEN /\ draftText' = "TB"
            /\ version' = editorBVer + 1
            /\ draftEpoch' = draftEpoch + 1
            /\ staleDraftHit' = (staleDraftHit \/ (editorBDraftEp < draftEpoch))
            /\ stalePubHit' = (stalePubHit \/ (editorBPubEp < pubEpoch))
       ELSE /\ UNCHANGED <<draftText, version, draftEpoch, staleDraftHit, stalePubHit>>
  /\ editorBPc' = "done"
  /\ UNCHANGED <<pubText, transKind, transSource, editorAPc, editorAVer, editorBVer,
                 pubEpoch, editorADraftEp, editorAPubEp, editorBDraftEp, editorBPubEp,
                 manualPc, autoPc, autoReadText, autoSnapKind, autoSnapSource, manualClobbered>>

(* --------------------------------------------------------------------------
 * Publish: PublishFormResolver.publishForm() -> FormService.publish()
 * Checks expectedVersion == form.version, writes fields + _drafts,
 * and increments version to expectedVersion + 1.
 * -------------------------------------------------------------------------- *)

EditorAPublishes ==
  /\ editorAPc = "loaded"
  /\ IF version = editorAVer
       THEN /\ pubText' = "TA"
            /\ draftText' = "TA"
            /\ version' = editorAVer + 1
            /\ pubEpoch' = pubEpoch + 1
            /\ staleDraftHit' = (staleDraftHit \/ (editorADraftEp < draftEpoch))
            /\ stalePubHit' = (stalePubHit \/ (editorAPubEp < pubEpoch))
       ELSE /\ UNCHANGED <<pubText, draftText, version, pubEpoch, staleDraftHit, stalePubHit>>
  /\ editorAPc' = "done"
  /\ UNCHANGED <<transKind, transSource, editorAVer, editorBPc, editorBVer,
                 draftEpoch, editorADraftEp, editorAPubEp, editorBDraftEp, editorBPubEp,
                 manualPc, autoPc, autoReadText, autoSnapKind, autoSnapSource, manualClobbered>>

EditorBPublishes ==
  /\ editorBPc = "loaded"
  /\ IF version = editorBVer
       THEN /\ pubText' = "TB"
            /\ draftText' = "TB"
            /\ version' = editorBVer + 1
            /\ pubEpoch' = pubEpoch + 1
            /\ staleDraftHit' = (staleDraftHit \/ (editorBDraftEp < draftEpoch))
            /\ stalePubHit' = (stalePubHit \/ (editorBPubEp < pubEpoch))
       ELSE /\ UNCHANGED <<pubText, draftText, version, pubEpoch, staleDraftHit, stalePubHit>>
  /\ editorBPc' = "done"
  /\ UNCHANGED <<transKind, transSource, editorAPc, editorAVer, editorBVer,
                 draftEpoch, editorADraftEp, editorAPubEp, editorBDraftEp, editorBPubEp,
                 manualPc, autoPc, autoReadText, autoSnapKind, autoSnapSource, manualClobbered>>

(* --------------------------------------------------------------------------
 * Manual translation: FormTranslationsResolver.updateFormTranslations()
 * Translates latest form text (draftText) and records _source = draftText.
 * -------------------------------------------------------------------------- *)

HumanSavesManualTranslation ==
  /\ manualPc = "idle"
  /\ transKind' = "manual"
  /\ transSource' = draftText
  /\ manualPc' = "done"
  /\ UNCHANGED <<version, draftText, pubText, editorAPc, editorAVer,
                 editorBPc, editorBVer, staleDraftHit, stalePubHit,
                 draftEpoch, pubEpoch, editorADraftEp, editorAPubEp,
                 editorBDraftEp, editorBPubEp, autoPc, autoReadText,
                 autoSnapKind, autoSnapSource, manualClobbered>>

(* --------------------------------------------------------------------------
 * Async AI translation: TranslateFormQueue.process()
 * Reads latest form text (draftText) + existing translation snapshot, calls AI,
 * then writes with conditional CAS (writeTranslations: expected == snapshot).
 * -------------------------------------------------------------------------- *)

AutoJobStarts ==
  /\ autoPc = "idle"
  /\ transSource # draftText
  /\ autoReadText' = draftText
  /\ autoSnapKind' = transKind
  /\ autoSnapSource' = transSource
  /\ autoPc' = "translating"
  /\ UNCHANGED <<version, draftText, pubText, transKind, transSource,
                 editorAPc, editorAVer, editorBPc, editorBVer,
                 staleDraftHit, stalePubHit, draftEpoch, pubEpoch,
                 editorADraftEp, editorAPubEp, editorBDraftEp, editorBPubEp,
                 manualPc, manualClobbered>>

AutoJobConditionalWrite ==
  /\ autoPc = "translating"
  /\ IF transKind = autoSnapKind /\ transSource = autoSnapSource
       THEN /\ manualClobbered' =
                 (manualClobbered \/ (transKind = "manual" /\ transSource = autoReadText))
            /\ transKind' = "auto"
            /\ transSource' = autoReadText
       ELSE /\ UNCHANGED <<transKind, transSource, manualClobbered>>
  /\ autoPc' = "done"
  /\ UNCHANGED <<version, draftText, pubText, editorAPc, editorAVer,
                 editorBPc, editorBVer, staleDraftHit, stalePubHit,
                 draftEpoch, pubEpoch, editorADraftEp, editorAPubEp,
                 editorBDraftEp, editorBPubEp, manualPc,
                 autoReadText, autoSnapKind, autoSnapSource>>

SystemSettled ==
  /\ editorAPc = "done"
  /\ editorBPc = "done"
  /\ manualPc = "done"
  /\ (autoPc = "done" \/ (autoPc = "idle" /\ transSource = draftText))
  /\ UNCHANGED vars

Next ==
  \/ EditorALoadsForm
  \/ EditorBLoadsForm
  \/ EditorASavesDraft
  \/ EditorBSavesDraft
  \/ EditorAPublishes
  \/ EditorBPublishes
  \/ HumanSavesManualTranslation
  \/ AutoJobStarts
  \/ AutoJobConditionalWrite
  \/ SystemSettled

Spec == Init /\ [][Next]_vars

(* --------------------------------------------------------------------------
 * Public translation projection (utils/translation.ts -> getPublicTranslations)
 * Only serves a stored translation when its _source matches pubText.
 * -------------------------------------------------------------------------- *)

PublicTranslationSource ==
  IF transKind # "none" /\ transSource = pubText
    THEN transSource
    ELSE "none"

(* --------------------------------------------------------------------------
 * Safety invariants
 * -------------------------------------------------------------------------- *)

\* Property 1: A stale draft save (version mismatch) never overwrites another
\* editor's saved draft. (Guarded by expectedVersion + version increment.)
NoStaleDraftSaveOverwrite ==
  ~staleDraftHit

\* Property 2: After one editor publishes new content, a concurrent editor
\* holding the pre-publish snapshot never silently overwrites it.
NoStalePublishOverwrite ==
  ~stalePubHit

\* Property 3: An async TranslateFormQueue job never overwrites a human's
\* manual translation saved while the job was running.
NoManualTranslationOverwriteByAutoJob ==
  ~manualClobbered

\* Property 4: The public form never serves a translation whose recorded
\* source text differs from the currently published text.
PublicTranslationMatchesPublishedText ==
  PublicTranslationSource \in {"none", pubText}

=============================================================================
