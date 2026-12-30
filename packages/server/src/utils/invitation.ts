export function normalizeInvitationRecipients(
  submittedEmails: string[],
  existingEmails: string[]
): string[] {
  const existing = new Set(existingEmails.map(email => email.trim().toLowerCase()))

  return Array.from(
    new Set(
      submittedEmails.map(email => email.trim().toLowerCase()).filter(email => !existing.has(email))
    )
  )
}

export const PERSONAL_INVITATION_SEPARATOR = '.'

// A personal invitation's link names the invitation and signs it, since its ID can be guessed.
// The workspace invite code is a nanoid, which never contains the separator.
export function isPersonalInvitationCode(code: string): boolean {
  return code.includes(PERSONAL_INVITATION_SEPARATOR)
}

export function isInvitedEmail(invitation: { email: string }, email: string): boolean {
  return invitation.email.trim().toLowerCase() === email.trim().toLowerCase()
}
