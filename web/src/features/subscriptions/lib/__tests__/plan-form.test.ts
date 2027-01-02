/*
Copyright (C) 2023-2026 QuantumNous

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as
published by the Free Software Foundation, either version 3 of the
License, or (at your option) any later version.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program. If not, see <https://www.gnu.org/licenses/>.

For commercial licensing, please contact support@quantumnous.com
*/
import type { TFunction } from 'i18next'
import { expect, test } from 'vitest'

import { subscriptionPlanSchema } from '../../types'
import {
  formValuesToPlanPayload,
  getPlanFormSchema,
  PLAN_FORM_DEFAULTS,
  planToFormValues,
} from '../plan-form'

const t = ((key: string) => key) as TFunction

const LEGACY_PLAN = {
  id: 1,
  title: 'Pro',
  price_amount: 10,
  duration_unit: 'month',
  duration_value: 1,
  quota_reset_period: 'never',
  enabled: true,
  sort_order: 0,
  max_purchase_per_user: 0,
  total_amount: 500000,
}

test('defaults legacy plan responses without concurrency_limit to unlimited', () => {
  const plan = subscriptionPlanSchema.parse(LEGACY_PLAN)

  expect(plan.concurrency_limit).toBe(0)
  expect(PLAN_FORM_DEFAULTS.concurrency_limit).toBe(0)
  expect(planToFormValues(plan).concurrency_limit).toBe(0)
})

test('preserves a positive concurrency limit through form and payload mapping', () => {
  const plan = subscriptionPlanSchema.parse({
    ...LEGACY_PLAN,
    concurrency_limit: 3,
  })
  const values = planToFormValues(plan)

  expect(values.concurrency_limit).toBe(3)
  expect(formValuesToPlanPayload(values).plan.concurrency_limit).toBe(3)
})

test('keeps zero as an explicit unlimited concurrency limit in the payload', () => {
  const values = { ...PLAN_FORM_DEFAULTS, concurrency_limit: 0 }

  expect(formValuesToPlanPayload(values).plan.concurrency_limit).toBe(0)
})

test('coerces numeric input and rejects concurrency limits outside 0-100000', () => {
  const schema = getPlanFormSchema(t)
  const validValues = { ...PLAN_FORM_DEFAULTS, title: 'Pro' }

  expect(
    schema.safeParse({ ...validValues, concurrency_limit: '3' })
  ).toMatchObject({ success: true, data: { concurrency_limit: 3 } })
  expect(
    schema.safeParse({ ...validValues, concurrency_limit: '0' })
  ).toMatchObject({ success: true, data: { concurrency_limit: 0 } })
  expect(
    schema.safeParse({ ...validValues, concurrency_limit: '100000' })
  ).toMatchObject({ success: true, data: { concurrency_limit: 100000 } })
  expect(
    schema.safeParse({ ...validValues, concurrency_limit: '-1' }).success
  ).toBe(false)
  expect(
    schema.safeParse({ ...validValues, concurrency_limit: '100001' }).success
  ).toBe(false)
})
