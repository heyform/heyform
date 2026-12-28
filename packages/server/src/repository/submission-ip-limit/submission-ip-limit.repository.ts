export interface NewIpLimit {
  formId: string
  ip: string
  count: number
  expiredAt: number
}
export interface IpLimit extends NewIpLimit {
  id: string
}
export abstract class SubmissionIpLimitRepository {
  abstract find(formId: string, ip: string): Promise<IpLimit | null>
  abstract rekey(formId: string, previousIp: string, ip: string): Promise<IpLimit | null>
  // Only update if the count and window still match the record that was read.
  abstract update(limit: IpLimit, values: Pick<NewIpLimit, 'count' | 'expiredAt'>): Promise<boolean>
  abstract release(formId: string, ip: string): Promise<void>
  abstract expired(now: number): Promise<IpLimit[]>
  abstract create(data: NewIpLimit): Promise<string>
  abstract deleteByIds(ids: string[]): Promise<boolean>
  abstract deleteInForms(formIds: string[]): Promise<boolean>
}
