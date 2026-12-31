import { Process, Processor } from '@nestjs/bull'

import { IntegrationService } from '../service/integration.service'
import { INTEGRATION_RECORD_TTL_DAYS } from '@model'

import { BaseQueue } from '../queue/base.queue'

@Processor('ExpireIntegrationRecordsSchedule')
export class ExpireIntegrationRecordsSchedule extends BaseQueue {
  constructor(private readonly integrations: IntegrationService) {
    super()
  }
  @Process()
  async expire() {
    await this.integrations.expireRecords(
      new Date(Date.now() - INTEGRATION_RECORD_TTL_DAYS * 86400000)
    )
  }
}
