export const title = "HeyForm Draft Edit, Publish, and Auto-Translation"

export const state = (v) => {
  const pub = `Published ${v.pubText}`
  const draft = v.draftText === v.pubText ? "in sync" : `draft ${v.draftText}`
  const trans = v.transKind === "none" ? "untranslated" : `${v.transKind}(${v.transSource})`
  const err = v.stalePubHit
    ? " [STALE OVERWRITE]"
    : v.manualClobbered
      ? " [MANUAL OVERWRITTEN]"
      : ""
  return `${pub} (${draft}) / ${trans}${err}`
}

export const group = (v) => {
  if (v.stalePubHit || v.staleDraftHit || v.manualClobbered) return "broken"
  if (v.transKind === "manual") return "manual"
  if (v.transKind === "auto") return "auto"
  return "editing"
}

export const colors = {
  editing: "blue",
  auto: "teal",
  manual: "purple",
  broken: "orange"
}

export const step = (action, from, to) => {
  switch (action) {
    case "EditorALoadsForm":
      return "Editor A opens form"
    case "EditorBLoadsForm":
      return "Editor B opens form"
    case "EditorASavesDraft":
      return to.version !== from.version ? "Editor A saves draft" : "Editor A draft rejected (stale)"
    case "EditorBSavesDraft":
      return to.version !== from.version ? "Editor B saves draft" : "Editor B draft rejected (stale)"
    case "EditorAPublishes":
      return to.pubEpoch !== from.pubEpoch ? "Editor A publishes" : "Editor A publish rejected (stale)"
    case "EditorBPublishes":
      return to.pubEpoch !== from.pubEpoch ? "Editor B publishes" : "Editor B publish rejected (stale)"
    case "HumanSavesManualTranslation":
      return "user saves manual translation"
    case "AutoJobStarts":
      return "translation job reads form"
    case "AutoJobConditionalWrite":
      return to.transKind === "auto" && to.transSource !== from.transSource
        ? "translation job writes result"
        : "translation job skips stale write"
    case "SystemSettled":
      return "system settles"
    default:
      return action
  }
}
