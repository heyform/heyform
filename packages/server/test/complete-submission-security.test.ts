import { CaptchaKindEnum, FieldKindEnum } from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import { PaymentIntentWebhookController } from '../src/controller/payment-intent-webhook.controller'
import { CompleteSubmissionResolver } from '../src/resolver/endpoint/complete-submission.resolver'

async function testPaymentUsesPublishedFormConfiguration() {
  let storedSubmission: Record<string, any> | undefined
  let updatedAnswer: Record<string, any> | undefined
  let paymentIntent: Record<string, any> | undefined
  const now = Math.floor(Date.now() / 1_000)
  const form = {
    id: 'form_1',
    teamId: 'team_1',
    name: 'Payment form',
    suspended: false,
    fields: [
      {
        id: 'payment_1',
        title: 'Pay',
        kind: FieldKindEnum.PAYMENT,
        validations: { required: true },
        properties: {
          currency: 'USD',
          price: { type: 'number', value: 49.99 }
        }
      },
      {
        id: 'payment_2',
        title: 'Additional payment field',
        kind: FieldKindEnum.PAYMENT,
        validations: { required: true },
        properties: {
          currency: 'EUR',
          price: { type: 'number', value: 10 }
        }
      }
    ],
    hiddenFields: [],
    logics: [],
    variables: [],
    settings: {
      active: true,
      allowArchive: true,
      captchaKind: CaptchaKindEnum.NONE
    },
    stripeAccount: {
      accountId: 'acct_1'
    }
  }
  const endpointService = {
    decryptToken: () => ({ formId: 'form_1', timestamp: now }),
    assertOpenToken: () => now,
    verifySpam: async () => false
  }
  const submissionService = {
    createWithinQuota: async (submission: Record<string, any>) => {
      storedSubmission = submission
      return 'submission_1'
    },
    updateAnswer: async (_submissionId: string, answer: Record<string, any>) => {
      updatedAnswer = answer
      return true
    },
    countInForm: async () => 0
  }
  const paymentService = {
    createPaymentIntent: async (options: Record<string, any>) => {
      paymentIntent = options
      return { id: 'pi_1', clientSecret: 'client_secret_1' }
    }
  }
  const resolver = new CompleteSubmissionResolver(
    endpointService as any,
    { findById: async () => form } as any,
    submissionService as any,
    { checkIp: async () => undefined } as any,
    { addQueue: () => undefined } as any,
    { addQueue: () => undefined } as any,
    paymentService as any
  )

  const result = await resolver.completeSubmission(
    {
      ip: '203.0.113.10',
      deviceId: 'device_1',
      lang: 'en',
      userAgent: {} as any
    },
    'anonymous_1',
    {
      formId: 'form_1',
      answers: {
        payment_1: {
          amount: 1,
          currency: 'xxx',
          billingDetails: { name: 'Respondent' }
        },
        payment_2: {
          amount: 2,
          currency: 'yyy',
          billingDetails: { name: 'Respondent' }
        }
      },
      hiddenFields: [],
      openToken: 'encrypted-token'
    }
  )

  assert.strictEqual(result.clientSecret, 'client_secret_1')
  assert.strictEqual(result.pseudonymId, undefined)
  assert.strictEqual(storedSubmission?.pseudonymId, undefined)
  assert.strictEqual(paymentIntent?.amount, 4999)
  assert.strictEqual(paymentIntent?.currency, 'usd')
  assert.strictEqual(storedSubmission?.answers[0].value.amount, 4999)
  assert.strictEqual(storedSubmission?.answers[0].value.currency, 'usd')
  assert.strictEqual(storedSubmission?.answers[1].value.amount, 1000)
  assert.strictEqual(storedSubmission?.answers[1].value.currency, 'eur')
  assert.strictEqual(storedSubmission?.answers[0].value.clientSecret, undefined)
  // Only the PaymentIntent created here is accepted by the webhook, and the answer isn't paid yet
  assert.strictEqual(updatedAnswer?.id, 'payment_1')
  assert.strictEqual(updatedAnswer?.value.pendingPaymentIntentId, 'pi_1')
  assert.strictEqual(updatedAnswer?.value.paymentIntentId, undefined)
  assert.strictEqual(updatedAnswer?.value.amount, 4999)
  assert.strictEqual(updatedAnswer?.value.clientSecret, undefined)
}

async function testPaymentWebhookDoesNotRequireOrPersistClientSecret() {
  let updatedAnswer: Record<string, any> | undefined
  const controller = new PaymentIntentWebhookController(
    {
      constructEvent: () => ({
        type: 'payment_intent.succeeded',
        data: {
          object: {
            id: 'pi_1',
            client_secret: 'client_secret_from_stripe',
            metadata: {
              submissionId: 'submission_1',
              fieldId: 'payment_1'
            },
            charges: {
              data: [
                {
                  billing_details: { name: 'Respondent' },
                  receipt_url: 'https://stripe.example/receipt'
                }
              ]
            }
          }
        }
      })
    } as any,
    {
      findById: async () => ({
        answers: [
          {
            id: 'payment_1',
            value: {
              amount: 4999,
              currency: 'usd',
              clientSecret: 'legacy_stored_secret',
              pendingPaymentIntentId: 'pi_1'
            }
          }
        ]
      }),
      updateAnswer: async (_submissionId: string, answer: Record<string, any>) => {
        updatedAnswer = answer
      }
    } as any,
    {} as any
  )

  await controller.webhook('valid_signature', { body: Buffer.from('{}') })

  assert.strictEqual(updatedAnswer?.value.clientSecret, undefined)
  assert.strictEqual(updatedAnswer?.value.pendingPaymentIntentId, undefined)
  assert.strictEqual(updatedAnswer?.value.paymentIntentId, 'pi_1')
  assert.strictEqual(updatedAnswer?.value.billingDetails.name, 'Respondent')
}

function setupOptionalPayment(intentError?: Error) {
  const deleted: Array<[string, string[]]> = []
  const released: string[] = []
  const stored: Record<string, any>[] = []
  let intents = 0
  const now = Math.floor(Date.now() / 1_000)
  const form = {
    id: 'form_1',
    teamId: 'team_1',
    name: 'Payment form',
    suspended: false,
    fields: [
      {
        id: 'payment_1',
        title: 'Pay',
        kind: FieldKindEnum.PAYMENT,
        validations: { required: false },
        properties: { currency: 'USD', price: { type: 'number', value: 10 } }
      }
    ],
    hiddenFields: [],
    logics: [],
    variables: [],
    settings: {
      active: true,
      allowArchive: true,
      captchaKind: CaptchaKindEnum.NONE,
      enableIpLimit: true,
      ipLimitCount: 1
    },
    stripeAccount: { accountId: 'acct_1' }
  }
  const resolver = new CompleteSubmissionResolver(
    {
      decryptToken: () => ({ formId: 'form_1', timestamp: now }),
      assertOpenToken: () => now,
      verifySpam: async () => false
    } as any,
    { findById: async () => form } as any,
    {
      createWithinQuota: async (submission: Record<string, any>) => {
        stored.push(submission)
        return 'submission_1'
      },
      updateAnswer: async () => false,
      deleteByIds: async (formId: string, ids: string[]) => deleted.push([formId, ids])
    } as any,
    {
      checkIp: async () => undefined,
      releaseIp: async (_form: unknown, key: string) => released.push(key)
    } as any,
    { addQueue: () => undefined } as any,
    { addQueue: () => undefined } as any,
    {
      createPaymentIntent: async () => {
        intents++
        if (intentError) throw intentError
        return { id: 'pi_1', clientSecret: 'client_secret_1' }
      }
    } as any
  )

  return {
    stored,
    deleted,
    released,
    get intents() {
      return intents
    },
    submit: (answers: Record<string, any>) =>
      resolver.completeSubmission(
        { ip: '203.0.113.10', deviceId: 'device_1', lang: 'en', userAgent: {} as any },
        'anonymous_1',
        { formId: form.id, answers, hiddenFields: [], openToken: 'encrypted-token' }
      )
  }
}

async function testSkippedPaymentDoesNotCreateAnIntent() {
  const payment = setupOptionalPayment()
  const result = await payment.submit({})

  assert.strictEqual(result.clientSecret, undefined)
  assert.strictEqual(payment.intents, 0)
  assert.deepStrictEqual(payment.stored[0].answers, [])
  assert.deepStrictEqual(payment.deleted, [])
  assert.deepStrictEqual(payment.released, [])
}

async function testPaymentInitializationFailureReleasesQuota() {
  const answers = { payment_1: { amount: 1000, currency: 'usd', billingDetails: { name: 'R' } } }

  // Stripe rejects the intent, or the pending intent cannot be saved on the answer.
  for (const intentError of [new Error('Stripe unavailable'), undefined]) {
    const payment = setupOptionalPayment(intentError)
    await assert.rejects(payment.submit(answers), intentError ?? /Failed to initialize payment/)
    assert.deepStrictEqual(payment.deleted, [['form_1', ['submission_1']]])
    assert.deepStrictEqual(payment.released, ['203.0.113.10'])
  }
}

async function testPseudonymIdIsStoredAndReturned() {
  let storedSubmission: Record<string, any> | undefined
  const now = Math.floor(Date.now() / 1_000)
  const form = {
    id: 'form_1',
    teamId: 'team_1',
    name: 'Pseudonymized form',
    suspended: false,
    fields: [
      {
        id: 'question_1',
        title: 'Answer',
        kind: FieldKindEnum.SHORT_TEXT,
        validations: { required: true }
      }
    ],
    hiddenFields: [],
    logics: [],
    variables: [],
    settings: {
      active: true,
      allowArchive: true,
      captchaKind: CaptchaKindEnum.NONE,
      generatePseudonymId: true
    }
  }
  const resolver = new CompleteSubmissionResolver(
    {
      decryptToken: () => ({ formId: 'form_1', timestamp: now }),
      assertOpenToken: () => now
    } as any,
    { findById: async () => form } as any,
    {
      createWithPseudonymWithinQuota: async (submission: Record<string, any>) => {
        storedSubmission = submission
        return { id: 'submission_1', pseudonymId: '7KQ2-9MX4' }
      }
    } as any,
    {} as any,
    { addQueue: () => undefined } as any,
    { addQueue: () => undefined } as any,
    {} as any
  )

  const result = await resolver.completeSubmission(
    {
      ip: '203.0.113.10',
      deviceId: 'device_1',
      lang: 'en',
      userAgent: { browser: { name: 'Browser' } } as any
    },
    'anonymous_1',
    {
      formId: 'form_1',
      answers: { question_1: 'Response' },
      hiddenFields: [],
      openToken: 'encrypted-token'
    }
  )

  assert.strictEqual(result.pseudonymId, '7KQ2-9MX4')
  assert.strictEqual(storedSubmission?.ip, '203.0.113.10')
  assert.deepStrictEqual(storedSubmission?.userAgent, { browser: { name: 'Browser' } })
}

async function run() {
  await testPaymentUsesPublishedFormConfiguration()
  await testSkippedPaymentDoesNotCreateAnIntent()
  await testPaymentInitializationFailureReleasesQuota()
  await testPaymentWebhookDoesNotRequireOrPersistClientSecret()
  await testPseudonymIdIsStoredAndReturned()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
