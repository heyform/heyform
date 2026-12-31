import { ExecutionContext, createParamDecorator } from '@nestjs/common'

import { GqlExecutionContext } from '@nestjs/graphql'

export const GraphqlRequest = createParamDecorator((_: any, context: ExecutionContext) => {
  const ctx = GqlExecutionContext.create(context)
  const { req } = ctx.getContext()
  return req
})

// Nest's @Headers() is always null in GraphQL resolvers
export const GraphqlAnonymousId = createParamDecorator((_: any, context: ExecutionContext) => {
  const ctx = GqlExecutionContext.create(context)
  const { req } = ctx.getContext()
  return req.get('x-anonymous-id')
})

export const GraphqlResponse = createParamDecorator((_: any, context: ExecutionContext) => {
  const ctx = GqlExecutionContext.create(context)
  const { req } = ctx.getContext()
  return req.res
})
