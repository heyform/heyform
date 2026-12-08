export abstract class FormAnalyticRepository {
  abstract averageVisits(formId: string, start: Date, end: Date): Promise<number>
  abstract incrementVisits(formId: string, start: Date, end: Date): Promise<void>
  abstract delete(formIds: string[]): Promise<boolean>
}
