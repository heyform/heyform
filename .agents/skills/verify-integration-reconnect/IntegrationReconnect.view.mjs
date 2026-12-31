export const title = "HeyForm OAuth2 Integration Reconnect and Delivery"

export const state = (v) => {
  const conn = v.connStatus === "active" ? "Account active" : "Account needs reconnect"
  const integ = v.integStatus === "active" ? "Integration active" : "Integration needs reconnect"
  const sub = v.jobState === "completed"
    ? "Delivered"
    : v.waiting
      ? "Submission waiting"
      : v.jobState === "active"
        ? "Delivering"
        : "Queued"
  const inflight = []
  if (v.workerPc === "mark_integ") inflight.push("stale integration mark pending")
  if (v.reconnPc !== "idle" && v.reconnPc !== "done") inflight.push("reconnecting")
  return `${conn} / ${integ} / ${sub}${inflight.length ? ` (${inflight.join(", ")})` : ""}`
}

export const group = (v) => {
  if (v.jobState === "completed") return "delivered"
  if (v.connStatus === "needs_reconnect" || v.integStatus === "needs_reconnect") return "disconnected"
  if (v.reconnPc !== "idle" && v.reconnPc !== "done") return "reconnecting"
  return "active"
}

export const colors = {
  active: "blue",
  reconnecting: "purple",
  disconnected: "orange",
  delivered: "teal"
}

export const step = (action, from, to) => {
  switch (action) {
    case "WorkerPickJobActive":
      return "worker starts delivery"
    case "WorkerPickJobNeedsReconnect":
      return "worker sees integration paused"
    case "WorkerRefreshSeesNeedsReconnect":
      return "worker sees account needs reconnect"
    case "WorkerDeliverWithFreshToken":
      return "delivery succeeds with fresh token"
    case "WorkerStartProviderRefresh":
      return "worker requests token refresh"
    case "ProviderRefreshSucceeds":
      return "provider returns refreshed token"
    case "WorkerSaveRefreshedTokens":
      return to.tokensState === "refreshed_v1"
        ? "worker saves refreshed token and delivers"
        : "worker skips stale token save and delivers"
    case "ProviderInvalidGrant":
      return "provider rejects refresh token (invalid_grant)"
    case "WorkerRecheckFindsReconnect":
      return "worker spots newer token and delivers"
    case "WorkerRecheckStillStale":
      return "worker confirms token still unrefreshed"
    case "WorkerMarkConnNeedsReconnect":
      return to.connStatus === "needs_reconnect"
        ? "worker marks account needs reconnect"
        : "worker skips stale account mark"
    case "WorkerMarkIntegNeedsReconnect":
      return "worker marks integration needs reconnect"
    case "WorkerRecheckAfterMark":
      return to.integStatus === "active" && from.integStatus === "needs_reconnect"
        ? "worker detects concurrent reconnect and restores integration"
        : "worker confirms account still needs reconnect"
    case "WorkerHoldAndFail":
      return "worker holds submission waiting and fails job"
    case "WorkerOnFailedResendIfActive":
      return to.jobState === "queued"
        ? "failure hook sees active integration and requeues"
        : "failure hook leaves submission waiting"
    case "UserReconnectAccount":
      return "user reconnects OAuth account"
    case "UserResumeReadIntegration":
      return "reconnect checks integration status"
    case "UserResumeActivateIntegration":
      return "reconnect reactivates integration"
    case "UserResumeResendWaiting":
      return from.waiting
        ? "reconnect requeues waiting submission"
        : "reconnect finishes (nothing waiting yet)"
    case "SystemQuiescent":
      return "system settles"
    default:
      return action
  }
}
