import {
  FieldKindEnum,
  Property,
  SubmissionCategoryEnum,
  SubmissionEditSource,
  Variable
} from '@heyform-inc/shared-types-enums'
import { IsBoolean, IsEnum, IsNumber, IsOptional, Max, Min } from 'class-validator'

import { FormDetailInput, HiddenFieldType, PropertyInput, PropertyType } from './form.graphql'
import { Field, InputType, ObjectType } from '@nestjs/graphql'
import GraphQLJSON, { GraphQLJSONObject } from 'graphql-type-json'

@InputType()
export class SubmissionLocationsInput extends FormDetailInput {
  @Field()
  start: Date

  @Field()
  end: Date
}

@InputType()
export class DeleteSubmissionInput extends FormDetailInput {
  @Field(type => [String])
  submissionIds: string[]
}

@InputType()
class AnswerInput {
  @Field()
  id: string

  @Field(type => String, { nullable: true })
  kind?: FieldKindEnum

  @Field(type => PropertyInput, { nullable: true })
  properties?: Property

  // Null clears the answer
  @Field(type => GraphQLJSON, { nullable: true })
  value?: any
}

@InputType()
export class SubmissionAnswersInput extends FormDetailInput {
  @Field()
  fieldId: string

  @Field({ nullable: true, defaultValue: 1 })
  @IsOptional()
  @IsNumber()
  @Min(1)
  page?: number

  @Field({ nullable: true, defaultValue: 30 })
  @IsOptional()
  @IsNumber()
  @Max(30)
  @Min(10)
  limit?: number

  // Only answers where the respondent typed an "Other" entry, for the report's Other row.
  @Field({ nullable: true })
  @IsOptional()
  @IsBoolean()
  otherOnly?: boolean
}

@InputType()
export class UpdateSubmissionAnswerInput extends FormDetailInput {
  @Field()
  submissionId: string

  @Field(type => AnswerInput)
  answer: AnswerInput
}

@InputType()
export class SubmissionsInput extends FormDetailInput {
  @Field(type => String, { nullable: true })
  @IsOptional()
  @IsEnum(Object.values(SubmissionCategoryEnum))
  category?: SubmissionCategoryEnum

  @Field({ nullable: true })
  @IsOptional()
  labelId?: string

  @Field({ nullable: true })
  @IsOptional()
  keyword?: string

  @Field({ nullable: true, defaultValue: 1 })
  @IsOptional()
  page?: number

  @Field({ nullable: true, defaultValue: 30 })
  @IsOptional()
  @Max(30)
  @Min(10)
  limit?: number
}

@InputType()
export class UpdateSubmissionsCategoryInput extends FormDetailInput {
  @Field(type => [String])
  submissionIds: string[]

  @Field(type => String)
  @IsEnum(Object.values(SubmissionCategoryEnum))
  category: SubmissionCategoryEnum
}

@ObjectType()
export class AnswerType {
  @Field()
  id: string

  @Field(type => String)
  kind: FieldKindEnum

  @Field()
  title: string

  @Field({ nullable: true })
  description?: string

  @Field(type => PropertyType)
  properties: Property

  @Field(type => GraphQLJSONObject)
  value: any
}

@ObjectType()
export class SubmissionCategoryType {
  @Field()
  id: string

  @Field()
  unviewed: number
}

@ObjectType()
export class HiddenFieldAnswerType extends HiddenFieldType {
  @Field({ nullable: true })
  value?: string
}

@ObjectType()
export class SubmissionEditType {
  // The answer before, or null if the question had none
  @Field(type => GraphQLJSONObject, { nullable: true })
  from?: Record<string, any>

  @Field(type => GraphQLJSONObject)
  to: Record<string, any>

  // Not set once the account is deleted
  @Field({ nullable: true })
  editorName?: string

  @Field()
  editedAt: number

  @Field(type => String)
  source: SubmissionEditSource
}

@ObjectType()
export class SubmissionType {
  @Field()
  id: string

  @Field({ nullable: true })
  pseudonymId?: string

  @Field({ nullable: true })
  category: string

  @Field({ nullable: true })
  title: string

  @Field(type => [GraphQLJSONObject])
  answers: Record<string, any>[]

  // Oldest first
  @Field(type => [SubmissionEditType])
  edits: SubmissionEditType[]

  @Field(type => [HiddenFieldAnswerType], { nullable: true })
  hiddenFields: HiddenFieldAnswerType[]

  @Field(type => [GraphQLJSONObject], { nullable: true })
  variables?: Variable[]

  @Field()
  endAt: number

  // Only set when the form displays IP addresses
  @Field({ nullable: true })
  ip?: string

  // The form's language the respondent answered in, when the form has translations
  @Field({ nullable: true })
  language?: string
}

@ObjectType()
export class SubmissionsType {
  @Field()
  total: number

  @Field(type => [SubmissionType])
  submissions: SubmissionType[]
}

@ObjectType()
class Answer2Type {
  @Field({ nullable: true })
  submissionId?: string

  @Field()
  kind: string

  @Field(type => GraphQLJSON, { nullable: true })
  value?: any

  @Field()
  endAt: number
}

@ObjectType()
export class SubmissionAnswersType {
  @Field()
  total: number

  @Field(type => [Answer2Type])
  answers: Answer2Type[]
}

@ObjectType()
export class SubmissionLocationType {
  @Field()
  code: string

  @Field()
  total: number
}
