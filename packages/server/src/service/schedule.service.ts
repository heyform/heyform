import { InjectQueue } from '@nestjs/bull'
import { Injectable, OnApplicationBootstrap } from '@nestjs/common'
import { Queue } from 'bull'

import { DATABASE_DIALECT } from '@environments'

@Injectable()
export class ScheduleService implements OnApplicationBootstrap {
  constructor(
    @InjectQueue('ExpireIntegrationRecordsSchedule')
    private readonly expireIntegrationRecords: Queue,
    @InjectQueue('ExpirePrivateSubmissionsSchedule')
    private readonly expirePrivateSubmissions: Queue,
    @InjectQueue('DeleteFormInTrashSchedule')
    private readonly deleteFormInTrashSchedule: Queue,
    @InjectQueue('ResetInviteCodeSchedule')
    private readonly resetInviteCodeSchedule: Queue,
    @InjectQueue('DeleteUserAccountSchedule')
    private readonly deleteUserAccountSchedule: Queue
  ) {}
  async onApplicationBootstrap(): Promise<any> {
    if (DATABASE_DIALECT !== 'mongo')
      await this.expireIntegrationRecords.add(null, { repeat: { cron: '0 0 * * * *' } })
    await Promise.all([
      this.expirePrivateSubmissions.add(null, { repeat: { cron: '0 0 * * * *' } }),
      this.deleteFormInTrashSchedule.add(null, {
        repeat: {
          cron: '0 0 * * * *'
        }
      }),
      this.resetInviteCodeSchedule.add(null, {
        repeat: {
          cron: '0 0 1 * * *'
        }
      }),
      this.deleteUserAccountSchedule.add(null, {
        repeat: {
          cron: '0 0 */1 * * *'
        }
      })
    ])
  }
}
