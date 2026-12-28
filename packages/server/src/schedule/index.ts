import { BullModule } from '@nestjs/bull'

import { DeleteFormInTrashSchedule } from './delete-form-in-trash.schedule'
import { DeleteUserAccountSchedule } from './delete-user-account.schedule'
import { ExpireIntegrationRecordsSchedule } from './expire-integration-records.schedule'
import { ExpirePrivateSubmissionsSchedule } from './expire-private-submissions.schedule'
import { ResetInviteCodeSchedule } from './reset-invite-code.schedule'
import { BullOptionsFactory } from '@config'

export const ScheduleProviders = {
  ExpireIntegrationRecordsSchedule,
  ExpirePrivateSubmissionsSchedule,
  DeleteFormInTrashSchedule,
  ResetInviteCodeSchedule,
  DeleteUserAccountSchedule
}

export const ScheduleModules = Object.keys(ScheduleProviders).map(scheduleName => {
  return BullModule.registerQueueAsync({
    name: scheduleName,
    useFactory: BullOptionsFactory
  })
})
