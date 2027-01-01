// @vitest-environment jsdom
import { FieldKindEnum, type FormModel } from '@heyform-inc/shared-types-enums'
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { calculateProgress, getRespondentFields, treeFields } from '../src/utils'

import { FormRenderer } from '../src/Renderer'
import { initI18n } from '../src/i18n'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  ;(window as any).heyform = { device: { android: false } }
  initI18n()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})

function createNetworkForm(renderInSinglePage = true): FormModel {
  return {
    id: 'network-form',
    fields: [
      {
        id: 'network_group',
        kind: FieldKindEnum.GROUP,
        title: ['Network parameters'],
        description: ['Enter your network configuration'],
        properties: {
          renderInSinglePage,
          fields: [
            {
              id: 'ip',
              kind: FieldKindEnum.SHORT_TEXT,
              title: ['IP'],
              validations: { required: true, rule: 'ipv4' as any }
            },
            {
              id: 'netmask',
              kind: FieldKindEnum.SHORT_TEXT,
              title: ['Netmask'],
              validations: { required: true, rule: 'ipv4' as any }
            },
            {
              id: 'gateway',
              kind: FieldKindEnum.SHORT_TEXT,
              title: ['Default gateway'],
              validations: { required: false, rule: 'ipv4' as any }
            },
            {
              id: 'dns',
              kind: FieldKindEnum.SHORT_TEXT,
              title: ['DNS'],
              validations: { required: true, rule: 'ipv4' as any }
            },
            {
              id: 'domain_search',
              kind: FieldKindEnum.SHORT_TEXT,
              title: ['Default domain search'],
              validations: { required: false, rule: 'fqdn' as any }
            }
          ]
        }
      },
      {
        id: 'thanks',
        kind: FieldKindEnum.THANK_YOU,
        title: ['All set!']
      }
    ],
    settings: {
      active: true,
      locale: 'en'
    }
  } as unknown as FormModel
}

function setInputValue(input: HTMLInputElement, value: string) {
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  nativeSetter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

test('getRespondentFields keeps single-page group as one page while preserving step mode when disabled', () => {
  const singlePage = getRespondentFields(createNetworkForm(true).fields)
  expect(singlePage.allFields).toHaveLength(1)
  expect(singlePage.allFields[0].id).toBe('network_group')
  expect(singlePage.allFields[0].properties?.fields).toHaveLength(5)

  const tree = treeFields(singlePage.allFields)
  expect(tree).toHaveLength(1)
  expect(tree[0].children?.map(c => c.id)).toEqual([
    'ip',
    'netmask',
    'gateway',
    'dns',
    'domain_search'
  ])

  const stepMode = getRespondentFields(createNetworkForm(false).fields)
  expect(stepMode.allFields).toHaveLength(6)
})

test('calculateProgress counts child questions of a single-page group', () => {
  const { allFields } = getRespondentFields(createNetworkForm(true).fields)

  expect(calculateProgress(allFields, {})).toEqual({
    questionCount: 5,
    percentage: 0
  })

  expect(
    calculateProgress(allFields, {
      ip: '192.168.1.10',
      netmask: '255.255.255.0'
    })
  ).toEqual({
    questionCount: 5,
    percentage: 40
  })

  expect(
    calculateProgress(
      allFields,
      {
        ip: '192.168.1.10',
        netmask: '255.255.255.0',
        dns: '1.1.1.1'
      },
      ['network_group']
    )
  ).toEqual({
    questionCount: 5,
    percentage: 100
  })
})

test('renders all grouped questions on one page, validates required & IPv4 rules, and submits values', async () => {
  const onSubmit = vi.fn().mockResolvedValue(undefined)
  const form = createNetworkForm(true)

  await act(async () => {
    root.render(<FormRenderer form={form} onSubmit={onSubmit} />)
  })

  expect(container.textContent).toContain('Network parameters')
  expect(container.textContent).toContain('IP')
  expect(container.textContent).toContain('Netmask')
  expect(container.textContent).toContain('Default gateway')
  expect(container.textContent).toContain('DNS')
  expect(container.textContent).toContain('Default domain search')

  const inputs = Array.from(container.querySelectorAll<HTMLInputElement>('input'))
  expect(inputs).toHaveLength(5)

  const formEl = container.querySelector<HTMLFormElement>('form')!
  expect(formEl).toBeTruthy()

  // Submit with empty required fields + invalid IP
  await act(async () => {
    setInputValue(inputs[0], 'not-an-ip')
  })
  await act(async () => {
    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
  })

  expect(onSubmit).not.toHaveBeenCalled()
  expect(container.querySelectorAll('.heyform-validation-error').length).toBeGreaterThanOrEqual(2)

  // Fill valid values and submit
  await act(async () => {
    setInputValue(inputs[0], '192.168.1.10')
    setInputValue(inputs[1], '255.255.255.0')
    setInputValue(inputs[2], '192.168.1.1')
    setInputValue(inputs[3], '1.1.1.1')
    setInputValue(inputs[4], 'corp.example.com')
  })

  await act(async () => {
    formEl.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
    await new Promise(resolve => setTimeout(resolve, 20))
  })

  expect(onSubmit).toHaveBeenCalledTimes(1)
  expect(onSubmit.mock.calls[0][0]).toEqual({
    ip: '192.168.1.10',
    netmask: '255.255.255.0',
    gateway: '192.168.1.1',
    dns: '1.1.1.1',
    domain_search: 'corp.example.com'
  })
})
