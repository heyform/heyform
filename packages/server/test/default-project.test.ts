import assert from 'assert'

import { ProjectService } from '../src/service/project.service'

const team = { id: 'team_1', createdAt: new Date('2026-01-01T00:00:00.000Z') }

function setup(project: Record<string, any> | null = null) {
  const created: Record<string, any>[] = []
  const members: Record<string, any>[] = []
  const lookups: unknown[][] = []
  const service = new ProjectService({
    create: async (row: Record<string, any>) => {
      created.push(row)
      return 'project_1'
    },
    findDefaultInTeam: async (...args: unknown[]) => {
      lookups.push(args)
      return project
    },
    members: async () => [],
    addMembers: async (rows: Record<string, any>[]) => {
      members.push(...rows)
      return rows
    }
  } as any)

  return { service, created, members, lookups }
}

async function testOnlyTheProjectCreatedWithTheTeamIsMarked() {
  const { service, created } = setup()

  await service.createByNewTeam(team.id, 'owner_1', 'First')
  await service.create({ teamId: team.id, name: 'Second', ownerId: 'owner_1' })

  assert.deepStrictEqual(
    created.map(({ name, isDefault }) => [name, isDefault]),
    [
      ['First', true],
      ['Second', undefined]
    ]
  )
}

// The two seconds after the team that a project from before isDefault may have been created in
async function testJoinerIsAddedToTheDefaultProject() {
  const { service, members, lookups } = setup({ id: 'project_1' })

  await service.addMemberToDefaultProject(team, 'user_1')

  assert.deepStrictEqual(lookups, [[team.id, new Date('2026-01-01T00:00:02.000Z')]])
  assert.deepStrictEqual(members, [{ projectId: 'project_1', memberId: 'user_1' }])
}

// The owner deleted it: the joiner isn't added to whichever project is now the oldest
async function testJoinerIsAddedToNoProjectWithoutADefault() {
  const { service, members } = setup(null)

  await service.addMemberToDefaultProject(team, 'user_1')

  assert.deepStrictEqual(members, [])
}

async function run() {
  await testOnlyTheProjectCreatedWithTheTeamIsMarked()
  await testJoinerIsAddedToTheDefaultProject()
  await testJoinerIsAddedToNoProjectWithoutADefault()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
