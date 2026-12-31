export const title = "HeyForm Auth, Verification, Invites, and Session Revocation"

export const state = (v) => {
  const ver = v.userVerified ? "Verified" : "Unverified"
  const email = v.userEmail === "alice" ? "alice" : "bob"
  const sess = v.sessRevoked
    ? v.sessExists
      ? "Session RESURRECTED"
      : "Sessions revoked"
    : "Session active"
  const guard = v.guardPc === "checked_valid" ? " (renewal pending)" : ""
  return `${ver} (${email}) / ${sess}${guard}`
}

export const group = (v) => {
  if (v.sessRevoked && v.sessExists) return "broken"
  if (v.inviteClaims > 1 || v.verifyCodeUses > 1 || v.unverifiedBypass) return "broken"
  if (v.sessRevoked) return "revoked"
  if (v.userVerified) return "verified"
  return "unverified"
}

export const colors = {
  unverified: "blue",
  verified: "teal",
  revoked: "purple",
  broken: "orange"
}

export const step = (action, from, to) => {
  switch (action) {
    case "Invitee1ClaimsPersonalInvite":
    case "Invitee2ClaimsPersonalInvite":
      return to.inviteClaims > from.inviteClaims
        ? "invitee claims personal invite"
        : "duplicate invite claim rejected"
    case "Verify1ConsumesCode":
    case "Verify2ConsumesCode":
      return to.verifyCodeUses > from.verifyCodeUses
        ? "user verifies email with code"
        : "duplicate code use rejected"
    case "UpdateEmailWritesAddress":
      return "user updates email address"
    case "UpdateEmailInvalidatesSessions":
      return "updateEmail revokes all sessions"
    case "AuthGuardChecksSession":
      return "old device passes AuthGuard session check"
    case "AuthGuardRenewsAndChecksVerified":
      return to.sessRevoked
        ? "old device AuthGuard renews and resurrects revoked session"
        : "old device AuthGuard renews session"
    case "SystemSettled":
      return "system settles"
    default:
      return action
  }
}
