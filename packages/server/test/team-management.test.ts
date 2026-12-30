import assert from 'assert'

import { TeamRoleEnum } from '../src/model'
import { SignUpResolver } from '../src/resolver/auth/sign-up.resolver'
import { CreateProjectResolver } from '../src/resolver/project/create-project.resolver'
import { CreateBrandKitResolver } from '../src/resolver/team/create-brand-kit.resolver'
import { CreateTeamResolver } from '../src/resolver/team/create-team.resolver'
import { InviteMemberResolver } from '../src/resolver/team/invite-member.resolver'
import { JoinTeamResolver } from '../src/resolver/team/join-team.resolver'
import { LeaveTeamResolver } from '../src/resolver/team/leave-team.resolver'
import { PublicTeamDetailResolver } from '../src/resolver/team/public-team-detail.resolver'
import { RemoveTeamMemberResolver } from '../src/resolver/team/remove-team-member.resolver'
import { ResetTeamInviteCodeResolver } from '../src/resolver/team/reset-team-invite-code.resolver'
import { TeamMembersResolver } from '../src/resolver/team/team-members.resolver'
import { TeamOverviewResolver } from '../src/resolver/team/team-overview.resolver'
import { TeamsResolver } from '../src/resolver/team/teams.resolver'
import { TransferTeamResolver } from '../src/resolver/team/transfer-team.resolver'
import { UpdateBrandKitResolver } from '../src/resolver/team/update-brand-kit.resolver'
import { UpdateTeamResolver } from '../src/resolver/team/update-team.resolver'
import { TeamMemberService } from '../src/service/team-member.service'
import { TeamService } from '../src/service/team.service'

import { WorkspaceStore, createWorkspaceStore } from './helpers/workspace'

// A workspace owned by Olivia. Carl is a collaborator in the first project; Dana is a
// collaborator in no project.
async function setup() {
  const store = createWorkspaceStore()
  const owner = store.addUser('Olivia')
  const collaborator = store.addUser('Carl')
  const bystander = store.addUser('Dana')
  const outsider = store.addUser('Otto')
  const { teamId, projectId } = await store.addTeam(owner, 'Acme')

  await store.addTeamMember(teamId, collaborator)
  await store.addTeamMember(teamId, bystander)
  await store.projectService.createMember({ projectId, memberId: collaborator.id })

  return { store, owner, collaborator, bystander, outsider, teamId, projectId }
}

// Everything a failed request must leave alone. Passing the guard records when the member was
// last seen, which is not a change the request made.
function snapshot(store: WorkspaceStore) {
  return JSON.stringify([
    store.teams,
    store.teamMembers.map(({ lastSeenAt, ...member }) => member),
    store.projects,
    store.projectMembers
  ])
}

async function testNewWorkspaceStartsWithItsOwnerAndAProject() {
  const store = createWorkspaceStore()
  const user = store.addUser('Olivia')
  const resolver = new CreateTeamResolver(store.teamService as any, store.projectService as any)

  const teamId = await resolver.createTeam(user as any, { name: 'Acme', projectName: 'Launch' })

  assert.strictEqual(store.teams.length, 1)
  assert.strictEqual(store.teams[0].ownerId, user.id)
  assert.strictEqual(store.teams[0].name, 'Acme')
  assert.deepStrictEqual(store.teamMembers, [
    { lastSeenAt: 0, teamId, memberId: user.id, role: TeamRoleEnum.ADMIN }
  ])

  assert.strictEqual(store.projects.length, 1)
  assert.strictEqual(store.projects[0].teamId, teamId)
  assert.strictEqual(store.projects[0].name, 'Launch')
  assert.strictEqual(store.projects[0].ownerId, user.id)
  assert.deepStrictEqual(store.projectMemberIds(store.projects[0].id), [user.id])

  // The creator can reach both through the guard straight away
  const { team } = await store.inProject(user, store.projects[0].id)

  assert.strictEqual(team.isOwner, true)
}

async function testOnlyTheOwnerChangesWorkspaceSettings() {
  const { store, owner, collaborator, teamId } = await setup()
  const resolver = new UpdateTeamResolver(store.teamService as any)
  const before = snapshot(store)

  await assert.rejects(
    resolver.updateTeam((await store.inTeam(collaborator, teamId)).team, {
      teamId,
      name: 'Hijacked'
    }),
    /permission to change the workspace settings/
  )
  assert.strictEqual(snapshot(store), before)

  const { team } = await store.inTeam(owner, teamId)

  await resolver.updateTeam(team, { teamId, name: 'Acme Inc.' })
  assert.strictEqual(store.teams[0].name, 'Acme Inc.')
  assert.strictEqual(store.teams[0].ownerId, owner.id)
}

async function testWorkspaceUpdateKeepsWhatWasNotSent() {
  const { store, owner, teamId } = await setup()
  const resolver = new UpdateTeamResolver(store.teamService as any)
  const { team } = await store.inTeam(owner, teamId)

  await resolver.updateTeam(team, { teamId, avatar: 'https://example.com/a.png' })
  assert.strictEqual(store.teams[0].name, 'Acme')
  assert.strictEqual(store.teams[0].avatar, 'https://example.com/a.png')
  assert.strictEqual('removeBranding' in store.teams[0], false)

  await resolver.updateTeam(team, { teamId, removeBranding: true })
  assert.strictEqual(store.teams[0].removeBranding, true)

  // Turning the branding back on is a `false`, which must not be dropped as an empty value
  await resolver.updateTeam(team, { teamId, removeBranding: false })
  assert.strictEqual(store.teams[0].removeBranding, false)
  assert.strictEqual(store.teams[0].avatar, 'https://example.com/a.png')
}

async function testOnlyTheOwnerResetsTheInviteCode() {
  const { store, owner, collaborator, outsider, teamId } = await setup()
  const resolver = new ResetTeamInviteCodeResolver(store.teamService as any)
  const oldCode = store.teams[0].inviteCode

  await assert.rejects(
    resolver.resetTeamInviteCode((await store.inTeam(collaborator, teamId)).team, { teamId }),
    /permission to reset workspace invite code/
  )
  assert.strictEqual(store.teams[0].inviteCode, oldCode)

  await resolver.resetTeamInviteCode((await store.inTeam(owner, teamId)).team, { teamId })

  const newCode = store.teams[0].inviteCode

  assert.notStrictEqual(newCode, oldCode)
  assert.ok(store.teams[0].inviteCodeExpireAt > Date.now() / 1000)

  // The link that was shared before the reset stops working
  assert.strictEqual(await store.teamService.findJoinableByInvite(teamId, oldCode), null)
  assert.ok(await store.teamService.findJoinableByInvite(teamId, newCode))
  assert.deepStrictEqual(store.teamMemberIds(teamId).includes(outsider.id), false)
}

async function testOwnershipMovesToAnotherMember() {
  const { store, owner, collaborator, bystander, teamId, projectId } = await setup()
  const privateProjectId = await store.addProject(teamId, owner, 'Private')
  const resolver = new TransferTeamResolver(store.teamService as any)

  // Bystander belongs to none of the two projects
  await resolver.transferTeam((await store.inTeam(owner, teamId)).team, owner as any, {
    teamId,
    memberId: bystander.id
  })

  assert.strictEqual(store.teams[0].ownerId, bystander.id)
  assert.deepStrictEqual(store.teams[0].ownerIds, [bystander.id])

  // The new owner can reach every project of the workspace
  assert.strictEqual((await store.inProject(bystander, projectId)).team.isOwner, true)
  assert.strictEqual((await store.inProject(bystander, privateProjectId)).team.isOwner, true)

  // The previous owner stays in the workspace, without the owner's rights
  assert.ok(store.teamMemberIds(teamId).includes(owner.id))
  assert.strictEqual((await store.inTeam(owner, teamId)).team.isOwner, false)
  await assert.rejects(
    resolver.transferTeam((await store.inTeam(owner, teamId)).team, owner as any, {
      teamId,
      memberId: collaborator.id
    }),
    /permission to change workspace ownership/
  )
}

async function testOwnershipTransferPreservesExistingProjectMemberships() {
  const { store, owner, collaborator, teamId, projectId } = await setup()
  const privateProjectId = await store.addProject(teamId, owner, 'Private')
  const resolver = new TransferTeamResolver(store.teamService as any)

  // Carl already has direct access to the first project.
  await resolver.transferTeam((await store.inTeam(owner, teamId)).team, owner as any, {
    teamId,
    memberId: collaborator.id
  })

  assert.deepStrictEqual(store.projectMemberIds(projectId), [owner.id, collaborator.id])
  assert.deepStrictEqual(store.projectMemberIds(privateProjectId), [owner.id])
  assert.strictEqual((await store.inProject(collaborator, privateProjectId)).team.isOwner, true)
}

async function testOwnershipOnlyMovesFromTheOwnerToAMember() {
  const { store, owner, collaborator, outsider, teamId } = await setup()
  const resolver = new TransferTeamResolver(store.teamService as any)
  const stranger = store.addUser('Sam')

  // Otto owns another workspace, which makes him no member of this one
  await store.addTeam(outsider, 'Other')

  const before = snapshot(store)

  await assert.rejects(
    resolver.transferTeam((await store.inTeam(collaborator, teamId)).team, collaborator as any, {
      teamId,
      memberId: collaborator.id
    }),
    /permission to change workspace ownership/
  )

  for (const memberId of [outsider.id, stranger.id, 'missing']) {
    await assert.rejects(
      resolver.transferTeam((await store.inTeam(owner, teamId)).team, owner as any, {
        teamId,
        memberId
      }),
      /workspace member does not exist/
    )
  }

  assert.strictEqual(snapshot(store), before)
}

async function testOwnersShareWorkspaceAndProjectAccess() {
  const { store, owner, collaborator, bystander, outsider, teamId } = await setup()
  const resolver = new TransferTeamResolver(store.teamService as any)
  const setOwner = async (actor: typeof owner, memberId: string, isOwner: boolean) =>
    resolver.setTeamMemberOwner((await store.inTeam(actor, teamId)).team, actor as any, {
      teamId,
      memberId,
      isOwner
    })

  const privateProjectId = await store.addProject(teamId, owner, 'Private')
  await assert.rejects(setOwner(collaborator, collaborator.id, true), /permission/)
  await assert.rejects(setOwner(owner, outsider.id, true), /workspace member does not exist/)
  await setOwner(owner, bystander.id, true)
  await setOwner(owner, bystander.id, true)

  assert.deepStrictEqual(store.teams[0].ownerIds, [owner.id, bystander.id])
  assert.strictEqual((await store.inProject(bystander, privateProjectId)).team.isOwner, true)
  const update = new UpdateTeamResolver(store.teamService as any)
  await update.updateTeam((await store.inTeam(bystander, teamId)).team, { teamId, name: 'Shared' })

  const members = await new TeamMembersResolver(
    store.userService as any,
    store.teamService as any
  ).teamMembers(owner as any, (await store.inTeam(owner, teamId)).team, { teamId })
  assert.deepStrictEqual(
    members
      .filter(member => (member as unknown as { isOwner: boolean }).isOwner)
      .map(member => member.id)
      .sort(),
    [owner.id, bystander.id].sort()
  )

  const teams = await new TeamsResolver(
    store.teamService as any,
    store.formService as any,
    store.projectService as any,
    { findAllInTeams: async () => [] } as any
  ).teams(bystander as any)
  assert.strictEqual(teams[0].isOwner, true)
  assert.ok(teams[0].projects.some(project => project.id === privateProjectId))

  const later = await new CreateProjectResolver(
    store.projectService as any,
    store.teamService as any
  ).createProject(collaborator as any, (await store.inTeam(collaborator, teamId)).team, {
    teamId,
    name: 'Later'
  })
  assert.strictEqual((await store.inProject(bystander, later)).team.isOwner, true)
  await assert.rejects(
    store.teamService.deleteMember(teamId, bystander.id, owner.id),
    /workspace owner/
  )

  // Transfer just the actor's position in the list.
  await resolver.transferTeam((await store.inTeam(owner, teamId)).team, owner as any, {
    teamId,
    memberId: collaborator.id
  })
  assert.deepStrictEqual(store.teams[0].ownerIds, [collaborator.id, bystander.id])
  assert.strictEqual(store.teams[0].ownerId, collaborator.id)
  assert.strictEqual((await store.inTeam(owner, teamId)).team.isOwner, false)

  await setOwner(collaborator, bystander.id, false)
  await assert.rejects(store.inProject(bystander, privateProjectId), /permission/)
  assert.strictEqual((await store.inTeam(bystander, teamId)).team.isOwner, false)
  await assert.rejects(setOwner(collaborator, collaborator.id, false), /at least one owner/)
}

async function testConcurrentOwnerRevocationKeepsAnOwner() {
  const { store, owner, bystander, teamId } = await setup()
  await store.teamService.changeOwnership(teamId, owner.id, bystander.id, 'grant')
  const results = await Promise.allSettled([
    store.teamService.changeOwnership(teamId, owner.id, owner.id, 'revoke'),
    store.teamService.changeOwnership(teamId, bystander.id, bystander.id, 'revoke')
  ])

  assert.strictEqual(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.strictEqual(store.teams[0].ownerIds.length, 1)
  assert.strictEqual(store.teams[0].ownerId, store.teams[0].ownerIds[0])
}

async function testDeletingAnOwnerAccountPreservesSharedWorkspace() {
  const { store, owner, bystander, teamId, projectId } = await setup()
  const formId = await store.addForm({ teamId, projectId })
  await store.teamService.changeOwnership(teamId, owner.id, bystander.id, 'grant')
  await store.teamService.removeAccountFromTeam(teamId, owner.id, async () => {
    assert.fail('The workspace still has another owner')
  })
  assert.deepStrictEqual(store.teams[0].ownerIds, [bystander.id])
  assert.strictEqual(store.teams[0].ownerId, bystander.id)
  assert.ok(!store.teamMemberIds(teamId).includes(owner.id))
  assert.strictEqual((await store.inForm(bystander, formId)).team.isOwner, true)
  await assert.rejects(store.inForm(owner, formId), /permission/)
}

async function testMembershipRemovalClearsPrivateChats() {
  const deleted: object[] = []
  const service = new TeamService(
    { findByIds: async () => [{ ownerId: 'owner' }], deleteMembers: async () => true } as any,
    {} as any,
    { withLock: async (_key: string, _ttl: string, run: () => Promise<boolean>) => run() } as any,
    { deleteAll: async (owner: object) => deleted.push(owner) } as any
  )
  await assert.rejects(service.deleteMember('team', 'owner'), /Cannot remove/)
  await assert.rejects(service.deleteMember('team', 'member', 'other'), /not allowed/)
  await service.deleteMember('team', 'removed', 'owner')
  await service.deleteMember('team', 'left')
  assert.deepStrictEqual(deleted, [
    { teamId: 'team', userId: 'removed' },
    { teamId: 'team', userId: 'left' }
  ])
}

async function testRemovedMemberLosesTheWorkspaceAndItsProjects() {
  const { store, owner, collaborator, bystander, teamId, projectId } = await setup()
  const secondProjectId = await store.addProject(teamId, owner, 'Second', [collaborator])
  // Carl also owns a workspace of his own, which removing him here must not touch
  const own = await store.addTeam(collaborator, 'Carl’s')
  const resolver = new RemoveTeamMemberResolver(
    store.teamService as any,
    new TeamMemberService(null, store.teamService as any, store.projectService as any, null, null)
  )

  assert.strictEqual(
    await resolver.removeTeamMember((await store.inTeam(owner, teamId)).team, owner as any, {
      teamId,
      memberId: collaborator.id
    }),
    true
  )

  assert.deepStrictEqual(store.teamMemberIds(teamId), [owner.id, bystander.id])
  assert.deepStrictEqual(store.projectMemberIds(projectId), [owner.id])
  assert.deepStrictEqual(store.projectMemberIds(secondProjectId), [owner.id])
  await assert.rejects(store.inTeam(collaborator, teamId), /permission to access the workspace/)
  await assert.rejects(store.inProject(collaborator, projectId), /permission to access/)

  assert.deepStrictEqual(store.teamMemberIds(own.teamId), [collaborator.id])
  assert.deepStrictEqual(store.projectMemberIds(own.projectId), [collaborator.id])
}

async function testOnlyTheOwnerRemovesMembersAndNeverThemself() {
  const { store, owner, collaborator, bystander, outsider, teamId } = await setup()
  const resolver = new RemoveTeamMemberResolver(
    store.teamService as any,
    new TeamMemberService(null, store.teamService as any, store.projectService as any, null, null)
  )
  const before = snapshot(store)

  await assert.rejects(
    resolver.removeTeamMember(
      (await store.inTeam(collaborator, teamId)).team,
      collaborator as any,
      {
        teamId,
        memberId: bystander.id
      }
    ),
    /not allowed in the workspace/
  )
  await assert.rejects(
    resolver.removeTeamMember((await store.inTeam(owner, teamId)).team, owner as any, {
      teamId,
      memberId: outsider.id
    }),
    /member in the workspace does not exist/
  )
  // A workspace without its owner could no longer be managed by anyone
  await assert.rejects(
    resolver.removeTeamMember((await store.inTeam(owner, teamId)).team, owner as any, {
      teamId,
      memberId: owner.id
    }),
    /not allowed in the workspace/
  )

  assert.strictEqual(snapshot(store), before)
}

async function testMemberLeavesTheWorkspaceAndItsProjects() {
  const { store, owner, collaborator, bystander, teamId, projectId } = await setup()
  const resolver = new LeaveTeamResolver(store.teamService as any, store.projectService as any)

  assert.strictEqual(
    await resolver.leaveTeam(collaborator as any, (await store.inTeam(collaborator, teamId)).team, {
      teamId
    }),
    true
  )

  assert.deepStrictEqual(store.teamMemberIds(teamId), [owner.id, bystander.id])
  assert.deepStrictEqual(store.projectMemberIds(projectId), [owner.id])
  await assert.rejects(store.inTeam(collaborator, teamId), /permission to access the workspace/)
}

async function testOwnerCannotLeaveTheWorkspace() {
  const { store, owner, teamId } = await setup()
  const resolver = new LeaveTeamResolver(store.teamService as any, store.projectService as any)
  const before = snapshot(store)

  await assert.rejects(
    resolver.leaveTeam(owner as any, (await store.inTeam(owner, teamId)).team, { teamId }),
    /not allowed in the workspace/
  )
  assert.strictEqual(snapshot(store), before)
}

function inviteSetup(store: WorkspaceStore, throttle?: (key: string) => void) {
  const sent: Record<string, any>[] = []
  const throttled: Record<string, any>[] = []
  const teamMemberService = new TeamMemberService(
    store.userService as any,
    store.teamService as any,
    store.projectService as any,
    {
      teamInvitation: async (email: string, options: Record<string, any>, lang: string) => {
        sent.push({ email, ...options, lang })
      }
    } as any,
    {
      throttler: async (key: string, limit: number, ttl: string, amount: number) => {
        throttled.push({ key, limit, ttl, amount })
        throttle?.(key)
      }
    } as any
  )
  const resolver = new InviteMemberResolver(teamMemberService)

  return { resolver, sent, throttled }
}

async function testInvitationGoesToEveryNewAddressOnce() {
  const { store, owner, teamId } = await setup()
  const { resolver, sent, throttled } = inviteSetup(store)
  const { team } = await store.inTeam(owner, teamId)

  assert.strictEqual(
    await resolver.inviteMember(team, owner as any, {
      teamId,
      // Carl is a member already, under any spelling of his address
      emails: ['New@Example.com', ' new@example.com ', 'CARL@example.com', 'second@example.com']
    }),
    true
  )

  assert.deepStrictEqual(
    sent.map(row => row.email),
    ['new@example.com', 'second@example.com']
  )
  assert.strictEqual(sent[0].userName, 'Olivia')
  assert.strictEqual(sent[0].teamName, 'Acme')
  assert.strictEqual(sent[0].lang, 'en')

  // Each recipient gets a link of their own, not the workspace's invite code
  const prefix = `/workspace/${teamId}/invitation/`
  const codes = sent.map(row => decodeURIComponent(row.link.split(prefix)[1]))
  assert.ok(sent.every(row => row.link.includes(prefix)))
  assert.ok(codes.every(code => !code.includes(store.teams[0].inviteCode)))
  assert.notStrictEqual(codes[0], codes[1])
  for (const [index, code] of codes.entries()) {
    const invitation = await store.teamService.findPersonalInvitation(teamId, code)
    assert.strictEqual(invitation?.email, sent[index].email)
  }

  // The hourly budget counts recipients, for the sender and for the workspace
  assert.deepStrictEqual(throttled, [
    { key: `invite-member:user:${owner.id}`, limit: 100, ttl: '1h', amount: 2 },
    { key: `invite-member:team:${teamId}`, limit: 100, ttl: '1h', amount: 2 }
  ])
  // An invitation is a link: nobody joins until they follow it
  assert.strictEqual(store.teamMemberIds(teamId).length, 3)
}

async function testInvitationLinkIsSignedAndReplacedOnReinvite() {
  const { store, owner, outsider, teamId } = await setup()
  const { resolver, sent } = inviteSetup(store)
  const other = await store.addTeam(outsider, 'Zeta')
  const { team } = await store.inTeam(owner, teamId)
  const codeOf = (row: Record<string, any>) => decodeURIComponent(row.link.split('/invitation/')[1])

  await resolver.inviteMember(team, owner as any, { teamId, emails: ['new@example.com'] })
  const first = codeOf(sent[0])
  const [id, signature] = first.split('.')

  assert.ok(await store.teamService.findPersonalInvitation(teamId, first))
  // The ID alone can be guessed: without the signature, or with another one, it's no link
  for (const code of [id, `${id}.`, `${id}.${'A'.repeat(signature.length)}`, `${id}.x.y`]) {
    assert.strictEqual(await store.teamService.findPersonalInvitation(teamId, code), null, code)
  }
  // Nor does it work for another workspace
  assert.strictEqual(await store.teamService.findPersonalInvitation(other.teamId, first), null)

  // Inviting the address again sends a new link and voids the old one
  await resolver.inviteMember(team, owner as any, { teamId, emails: ['new@example.com'] })
  const second = codeOf(sent[1])
  assert.notStrictEqual(second, first)
  assert.strictEqual(await store.teamService.findPersonalInvitation(teamId, first), null)
  assert.ok(await store.teamService.findPersonalInvitation(teamId, second))
  assert.strictEqual(store.invitations.length, 1)

  // And it expires
  store.invitations[0].expireAt = Math.floor(Date.now() / 1000) - 1
  assert.strictEqual(await store.teamService.findPersonalInvitation(teamId, second), null)
}

function joinSetup(store: WorkspaceStore) {
  return new JoinTeamResolver(
    store.teamService as any,
    store.userService as any,
    { joinWorkspaceAlert: () => undefined } as any,
    store.projectService as any
  )
}

async function testPersonalInvitationAdmitsOnlyItsRecipientOnce() {
  const { store, outsider, teamId, projectId } = await setup()
  const resolver = joinSetup(store)
  const invitee = store.addUser('Ivy')
  const codes = await store.teamService.createPersonalInvitations(teamId, ['ivy@example.com'])
  const inviteCode = codes.get('ivy@example.com')!

  // Someone the link was forwarded to can't use it
  const before = snapshot(store)
  await assert.rejects(
    resolver.joinTeam(outsider as any, { teamId, inviteCode }),
    /sent to another email address/
  )
  assert.strictEqual(snapshot(store), before)
  assert.strictEqual(store.invitations.length, 1)

  // The recipient joins, under any spelling of the address, and ends up in the default project
  assert.strictEqual(
    await resolver.joinTeam({ ...invitee, email: 'Ivy@Example.com' } as any, {
      teamId,
      inviteCode
    }),
    true
  )
  assert.ok(store.teamMemberIds(teamId).includes(invitee.id))
  assert.ok(store.projectMemberIds(projectId).includes(invitee.id))
  assert.deepStrictEqual(store.invitations, [])

  // It's used up: leaving and coming back needs a new invitation
  await store.teamService.deleteMember(teamId, invitee.id, invitee.id)
  await assert.rejects(
    resolver.joinTeam(invitee as any, { teamId, inviteCode }),
    /invitation is invalid or expired/
  )
}

async function testConcurrentJoinsUseAPersonalInvitationOnce() {
  const { store, teamId } = await setup()
  const resolver = joinSetup(store)
  const invitee = store.addUser('Ivy')
  const inviteCode = (
    await store.teamService.createPersonalInvitations(teamId, [invitee.email])
  ).get(invitee.email)!

  const results = await Promise.allSettled([
    resolver.joinTeam(invitee as any, { teamId, inviteCode }),
    resolver.joinTeam(invitee as any, { teamId, inviteCode })
  ])

  assert.strictEqual(results.filter(result => result.status === 'fulfilled').length, 1)
  assert.strictEqual(store.teamMemberIds(teamId).filter(id => id === invitee.id).length, 1)
}

async function testPersonalInvitationSignUpIsForItsRecipientOnly() {
  const environments = require('@environments')
  const originalRegistration = environments.APP_DISABLE_REGISTRATION
  const { store, teamId, projectId } = await setup()
  const created: string[] = []
  const deleted: string[] = []
  const resolver = new SignUpResolver(
    {
      createUserActivity: () => undefined,
      login: async () => undefined,
      getVerificationCodeWithRateLimit: async () => '123456'
    } as any,
    {
      findByEmail: async () => null,
      create: async (user: Record<string, any>) => {
        const added = store.addUser(user.name)
        created.push(user.email)
        return added.id
      },
      delete: async (id: string) => {
        deleted.push(id)
      },
      findById: async (id: string) => store.users.find(row => row.id === id) ?? null
    } as any,
    { joinWorkspaceAlert: () => undefined, emailVerificationRequest: () => undefined } as any,
    store.teamService as any,
    store.projectService as any
  )
  const client = { deviceId: 'device_1', lang: 'en' } as any
  const response = { clearCookie: () => undefined }
  const inviteCode = (
    await store.teamService.createPersonalInvitations(teamId, ['ivy@example.com'])
  ).get('ivy@example.com')!
  const details = (email: string) => ({
    name: 'Ivy',
    email,
    password: 'StrongPassword1!',
    teamId,
    inviteCode
  })

  try {
    // It lets the invitee register even with registration closed, so nobody else may use it
    environments.APP_DISABLE_REGISTRATION = true
    await assert.rejects(
      resolver.signUp(client, response, details('mallory@example.com')),
      /email address the invitation was sent to/
    )
    assert.deepStrictEqual(created, [])
    assert.strictEqual(store.invitations.length, 1)

    assert.strictEqual(await resolver.signUp(client, response, details('ivy@example.com')), true)
    const ivy = store.users.find(row => row.name === 'Ivy')!
    assert.ok(store.teamMemberIds(teamId).includes(ivy.id))
    assert.ok(store.projectMemberIds(projectId).includes(ivy.id))
    // Signing up used it
    assert.deepStrictEqual(store.invitations, [])
    assert.deepStrictEqual(deleted, [])
  } finally {
    environments.APP_DISABLE_REGISTRATION = originalRegistration
  }
}

async function testInvitingOnlyMembersSendsNothing() {
  const { store, owner, teamId } = await setup()
  const { resolver, sent, throttled } = inviteSetup(store)

  assert.strictEqual(
    await resolver.inviteMember((await store.inTeam(owner, teamId)).team, owner as any, {
      teamId,
      emails: ['carl@example.com', 'Olivia@example.com']
    }),
    true
  )
  assert.deepStrictEqual(sent, [])
  assert.deepStrictEqual(throttled, [])
}

async function testOnlyTheOwnerInvites() {
  const { store, collaborator, teamId } = await setup()
  const { resolver, sent, throttled } = inviteSetup(store)

  await assert.rejects(
    resolver.inviteMember((await store.inTeam(collaborator, teamId)).team, collaborator as any, {
      teamId,
      emails: ['new@example.com']
    }),
    /permission to invite member/
  )
  assert.deepStrictEqual(sent, [])
  assert.deepStrictEqual(throttled, [])
}

async function testInvitationOverTheBudgetSendsNothing() {
  const { store, owner, teamId } = await setup()

  for (const blocked of ['user', 'team']) {
    const { resolver, sent } = inviteSetup(store, key => {
      if (key.startsWith(`invite-member:${blocked}:`)) {
        throw new Error('Too many requests')
      }
    })

    await assert.rejects(
      resolver.inviteMember((await store.inTeam(owner, teamId)).team, owner as any, {
        teamId,
        emails: ['new@example.com']
      }),
      /Too many requests/
    )
    assert.deepStrictEqual(sent, [], `${blocked} budget`)
  }
}

async function testInvitationPageOnlyOffersAValidLink() {
  const { store, owner, teamId } = await setup()
  const resolver = new PublicTeamDetailResolver(store.teamService as any, store.userService as any)
  const inviteCode = store.teams[0].inviteCode

  const detail = await resolver.publicTeamDetail({ teamId, inviteCode })

  assert.strictEqual(detail.id, teamId)
  assert.strictEqual(detail.name, 'Acme')
  assert.strictEqual(detail.memberCount, 3)
  assert.strictEqual(detail.owner.name, owner.name)
  assert.strictEqual(detail.allowJoinByInviteLink, true)
  // The page must not hand out what joining needs
  assert.strictEqual('inviteCode' in detail, false)

  assert.strictEqual(
    (await resolver.publicTeamDetail({ teamId, inviteCode: 'wrong' })).allowJoinByInviteLink,
    false
  )

  store.teams[0].inviteCodeExpireAt = Math.floor(Date.now() / 1000) - 1
  assert.strictEqual(
    (await resolver.publicTeamDetail({ teamId, inviteCode })).allowJoinByInviteLink,
    false
  )

  store.teams[0].inviteCodeExpireAt = Math.floor(Date.now() / 1000) + 3600
  store.teams[0].allowJoinByInviteLink = false
  assert.strictEqual(
    (await resolver.publicTeamDetail({ teamId, inviteCode })).allowJoinByInviteLink,
    false
  )

  await assert.rejects(
    resolver.publicTeamDetail({ teamId: 'missing', inviteCode }),
    /workspace does not exist/
  )

  // A personal invitation opens the page even with the workspace link turned off
  const codes = await store.teamService.createPersonalInvitations(teamId, ['new@example.com'])
  const personal = codes.get('new@example.com')!
  assert.strictEqual(
    (await resolver.publicTeamDetail({ teamId, inviteCode: personal })).allowJoinByInviteLink,
    true
  )
  assert.strictEqual(
    (await resolver.publicTeamDetail({ teamId, inviteCode: `${personal}x` })).allowJoinByInviteLink,
    false
  )
}

async function testMemberListCarriesRolesAndTheOwner() {
  const { store, owner, collaborator, bystander, teamId } = await setup()
  const resolver = new TeamMembersResolver(store.userService as any, store.teamService as any)

  await store.teamService.updateMember(teamId, bystander.id, { role: TeamRoleEnum.MEMBER })

  // Passing the guard is what records when a member was last seen
  const { team } = await store.inTeam(collaborator, teamId)
  const members: any[] = await resolver.teamMembers(collaborator as any, team, { teamId })
  const byId = (id: string) => members.find(row => row.id === id)

  assert.strictEqual(members.length, 3)
  assert.deepStrictEqual(
    [byId(owner.id).role, byId(collaborator.id).role, byId(bystander.id).role],
    [TeamRoleEnum.ADMIN, TeamRoleEnum.COLLABORATOR, TeamRoleEnum.MEMBER]
  )
  assert.deepStrictEqual(
    [byId(owner.id).isOwner, byId(collaborator.id).isOwner, byId(bystander.id).isOwner],
    [true, false, false]
  )
  assert.ok(byId(collaborator.id).lastSeenAt > 0)
  assert.strictEqual(byId(bystander.id).lastSeenAt, 0)
}

async function testWorkspaceListOnlyShowsWhatTheMemberBelongsTo() {
  const { store, owner, collaborator, bystander, outsider, teamId, projectId } = await setup()
  const privateProjectId = await store.addProject(teamId, owner, 'Private')
  const other = await store.addTeam(outsider, 'Zeta')

  await store.addTeamMember(other.teamId, collaborator)
  await store.addForm({ teamId, projectId })
  await store.addForm({ teamId, projectId })
  await store.addForm({ teamId, projectId: privateProjectId })

  const resolver = new TeamsResolver(
    store.teamService as any,
    store.formService as any,
    store.projectService as any,
    {
      findAllInTeams: async (teamIds: string[]) =>
        [{ id: 'kit_1', teamId }].filter(row => teamIds.includes(row.teamId))
    } as any
  )

  const teams = await resolver.teams(collaborator as any)

  assert.deepStrictEqual(
    teams.map(team => team.name),
    ['Acme', 'Zeta']
  )

  const [acme, zeta] = teams

  assert.strictEqual(acme.isOwner, false)
  // Anyone holding the code can join, so only owners get it
  assert.strictEqual('inviteCode' in acme, false)
  assert.strictEqual('inviteCodeExpireAt' in acme, false)
  assert.strictEqual(acme.memberCount, 3)
  // The project Carl is not in stays out of his list, with its forms
  assert.deepStrictEqual(
    acme.projects.map(project => project.id),
    [projectId]
  )
  assert.deepStrictEqual(acme.projects[0].members, [owner.id, collaborator.id])
  assert.strictEqual(acme.projects[0].formCount, 2)
  assert.deepStrictEqual(
    acme.brandKits.map(row => row.id),
    ['kit_1']
  )

  // A workspace joined without a project: listed, and empty
  assert.strictEqual(zeta.memberCount, 2)
  assert.deepStrictEqual(zeta.projects, [])
  assert.deepStrictEqual(zeta.brandKits, [])

  const owned = await resolver.teams(owner as any)

  assert.strictEqual(owned.length, 1)
  assert.strictEqual(owned[0].isOwner, true)
  assert.strictEqual(owned[0].inviteCode, store.teams[0].inviteCode)
  assert.strictEqual(owned[0].inviteCodeExpireAt, store.teams[0].inviteCodeExpireAt)
  // Newest project first
  assert.deepStrictEqual(
    owned[0].projects.map(project => project.id),
    [privateProjectId, projectId]
  )
  assert.strictEqual(owned[0].projects.find(row => row.id === privateProjectId).formCount, 1)

  // A member in no project, and a user in no workspace
  assert.deepStrictEqual((await resolver.teams(bystander as any))[0].projects, [])
  assert.deepStrictEqual(await resolver.teams(store.addUser('Nobody') as any), [])
}

async function testOverviewCountsTheWorkspace() {
  const { store, owner, outsider, teamId, projectId } = await setup()
  const formId = await store.addForm({ teamId, projectId })
  const other = await store.addTeam(outsider, 'Other')
  const otherFormId = await store.addForm({ teamId: other.teamId, projectId: other.projectId })

  store.addSubmission(formId)
  store.addSubmission(formId)
  store.addSubmission(otherFormId)
  store.teams[0].storageQuota = 1024

  const overview = await new TeamOverviewResolver(
    store.teamService as any,
    store.formService as any,
    store.submissionService as any
  ).teamOverview((await store.inTeam(owner, teamId)).team, { teamId })

  assert.deepStrictEqual(overview, {
    memberCount: 3,
    formCount: 1,
    submissionQuota: 2,
    storageQuota: 1024
  })
}

async function testWorkspaceHasOneBrandKit() {
  const { store, owner, teamId } = await setup()
  const kits: Record<string, any>[] = []
  const resolver = new CreateBrandKitResolver({
    findByTeamId: async (id: string) => kits.find(row => row.teamId === id) ?? null,
    create: async (kit: Record<string, any>) => {
      kits.push({ id: `kit_${kits.length + 1}`, ...kit })
      return kits[kits.length - 1].id
    }
  } as any)
  const { team } = await store.inTeam(owner, teamId)

  const first = await resolver.createBrandKit(team, {
    teamId,
    logo: 'https://example.com/logo.png',
    theme: { fontFamily: 'Inter' }
  })
  // Asking again returns the kit that exists, and leaves it as it is
  const second = await resolver.createBrandKit(team, {
    teamId,
    logo: 'https://example.com/other.png',
    theme: {}
  })

  assert.strictEqual(second, first)
  assert.deepStrictEqual(kits, [
    { id: first, teamId, logo: 'https://example.com/logo.png', theme: { fontFamily: 'Inter' } }
  ])
}

async function testBrandKitIsEditedByEveryoneButTheMemberRole() {
  const { store, owner, collaborator, bystander, teamId } = await setup()
  const kits: Record<string, any>[] = []
  const brandKitService = {
    findByTeamId: async (id: string) => kits.find(row => row.teamId === id) ?? null,
    create: async (kit: Record<string, any>) => {
      kits.push({ id: `kit_${kits.length + 1}`, ...kit })
      return kits[kits.length - 1].id
    },
    update: async (id: string, updates: Record<string, any>) => {
      Object.assign(kits.find(row => row.teamId === id)!, updates)
      return true
    }
  }
  const create = new CreateBrandKitResolver(brandKitService as any)
  const update = new UpdateBrandKitResolver(brandKitService as any)

  await store.teamService.updateMember(teamId, bystander.id, { role: TeamRoleEnum.MEMBER })

  const member = (await store.inTeam(bystander, teamId)).team
  await assert.rejects(
    create.createBrandKit(member, { teamId, logo: 'https://example.com/a.png', theme: {} }),
    /permission to edit the brand kit/
  )
  assert.deepStrictEqual(kits, [])

  // A collaborator creates it, and the owner changes it
  const kitId = await create.createBrandKit((await store.inTeam(collaborator, teamId)).team, {
    teamId,
    logo: 'https://example.com/a.png',
    theme: {}
  })
  assert.strictEqual(
    await update.updateBrandKit((await store.inTeam(owner, teamId)).team, {
      teamId,
      logo: 'https://example.com/b.png'
    } as any),
    true
  )

  await assert.rejects(
    update.updateBrandKit(member, { teamId, logo: 'https://example.com/c.png' } as any),
    /permission to edit the brand kit/
  )
  assert.deepStrictEqual(kits, [
    { id: kitId, teamId, logo: 'https://example.com/b.png', theme: {} }
  ])
}

async function run() {
  await testNewWorkspaceStartsWithItsOwnerAndAProject()
  await testOnlyTheOwnerChangesWorkspaceSettings()
  await testWorkspaceUpdateKeepsWhatWasNotSent()
  await testOnlyTheOwnerResetsTheInviteCode()
  await testOwnershipMovesToAnotherMember()
  await testOwnershipTransferPreservesExistingProjectMemberships()
  await testOwnershipOnlyMovesFromTheOwnerToAMember()
  await testOwnersShareWorkspaceAndProjectAccess()
  await testConcurrentOwnerRevocationKeepsAnOwner()
  await testDeletingAnOwnerAccountPreservesSharedWorkspace()
  await testMembershipRemovalClearsPrivateChats()
  await testRemovedMemberLosesTheWorkspaceAndItsProjects()
  await testOnlyTheOwnerRemovesMembersAndNeverThemself()
  await testMemberLeavesTheWorkspaceAndItsProjects()
  await testOwnerCannotLeaveTheWorkspace()
  await testInvitationGoesToEveryNewAddressOnce()
  await testInvitationLinkIsSignedAndReplacedOnReinvite()
  await testPersonalInvitationAdmitsOnlyItsRecipientOnce()
  await testConcurrentJoinsUseAPersonalInvitationOnce()
  await testPersonalInvitationSignUpIsForItsRecipientOnly()
  await testInvitingOnlyMembersSendsNothing()
  await testOnlyTheOwnerInvites()
  await testInvitationOverTheBudgetSendsNothing()
  await testInvitationPageOnlyOffersAValidLink()
  await testMemberListCarriesRolesAndTheOwner()
  await testWorkspaceListOnlyShowsWhatTheMemberBelongsTo()
  await testOverviewCountsTheWorkspace()
  await testWorkspaceHasOneBrandKit()
  await testBrandKitIsEditedByEveryoneButTheMemberRole()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
