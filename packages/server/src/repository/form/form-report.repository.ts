import type { FormReportResponse } from '@model'

export interface FormReport {
  id: string
  formId: string
  responses: FormReportResponse[]
}

export abstract class FormReportRepository {
  abstract findByForm(formId: string): Promise<FormReport | null>
  abstract create(data: Omit<FormReport, 'id'>): Promise<string>
  abstract update(id: string, responses: FormReportResponse[]): Promise<boolean>
}
