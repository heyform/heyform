import { FormSettings } from '@heyform-inc/shared-types-enums'

import { FormSettingType } from '@graphql'
import { Parent, ResolveField, Resolver } from '@nestjs/graphql'
import { getDefaultContentLanguage } from '@utils'

@Resolver(of => FormSettingType)
export class FormSettingResolver {
  @ResolveField(returns => String, { nullable: true })
  defaultLanguage(@Parent() settings: FormSettings): string {
    return getDefaultContentLanguage(settings)
  }

  // Form access passwords are one-way credentials. Keep the nullable field for API compatibility,
  // but never expose either legacy plaintext or the stored bcrypt hash to GraphQL clients.
  @ResolveField(returns => String, { nullable: true })
  password(): null {
    return null
  }
}
