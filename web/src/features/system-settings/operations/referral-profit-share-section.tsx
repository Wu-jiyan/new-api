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
import { zodResolver } from '@hookform/resolvers/zod'
import { useEffect, useMemo, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import * as z from 'zod'

import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

import {
  SettingsForm,
  SettingsSwitchContent,
  SettingsSwitchItem,
} from '../components/settings-form-layout'
import { SettingsPageFormActions } from '../components/settings-page-context'
import { SettingsSection } from '../components/settings-section'
import { useResetForm } from '../hooks/use-reset-form'
import { useUpdateOption } from '../hooks/use-update-option'
import { safeNumberFieldProps } from '../utils/numeric-field'

type Translate = (key: string, options?: Record<string, unknown>) => string

const DISPLAY_MODES = ['vague', 'percent'] as const

const createReferralProfitShareSchema = (t: Translate) =>
  z.object({
    referral_profit_share_setting: z.object({
      enabled: z.boolean(),
      ratio: z.coerce
        .number()
        .min(0, t('Profit share ratio must be at least 0'))
        .max(100, t('Profit share ratio must be at most 100')),
      display_mode: z.enum(DISPLAY_MODES),
    }),
  })

type ReferralProfitShareFormInput = z.input<
  ReturnType<typeof createReferralProfitShareSchema>
>
type ReferralProfitShareFormValues = z.output<
  ReturnType<typeof createReferralProfitShareSchema>
>

type FlatReferralProfitShareDefaults = {
  'referral_profit_share_setting.enabled': boolean
  'referral_profit_share_setting.ratio': number
  'referral_profit_share_setting.display_mode': string
}

type ReferralProfitShareSectionProps = {
  defaultValues: FlatReferralProfitShareDefaults
}

const buildFormDefaults = (
  defaults: ReferralProfitShareSectionProps['defaultValues']
): ReferralProfitShareFormInput => ({
  referral_profit_share_setting: {
    enabled: defaults['referral_profit_share_setting.enabled'],
    ratio: defaults['referral_profit_share_setting.ratio'],
    display_mode: DISPLAY_MODES.includes(
      defaults[
        'referral_profit_share_setting.display_mode'
      ] as (typeof DISPLAY_MODES)[number]
    )
      ? (defaults[
          'referral_profit_share_setting.display_mode'
        ] as (typeof DISPLAY_MODES)[number])
      : 'vague',
  },
})

const normalizeDefaults = (
  defaults: ReferralProfitShareSectionProps['defaultValues']
): FlatReferralProfitShareDefaults => ({
  'referral_profit_share_setting.enabled':
    defaults['referral_profit_share_setting.enabled'],
  'referral_profit_share_setting.ratio':
    defaults['referral_profit_share_setting.ratio'],
  'referral_profit_share_setting.display_mode':
    defaults['referral_profit_share_setting.display_mode'],
})

const normalizeFormValues = (
  values: ReferralProfitShareFormValues
): FlatReferralProfitShareDefaults => ({
  'referral_profit_share_setting.enabled':
    values.referral_profit_share_setting.enabled,
  'referral_profit_share_setting.ratio':
    values.referral_profit_share_setting.ratio,
  'referral_profit_share_setting.display_mode':
    values.referral_profit_share_setting.display_mode,
})

export function ReferralProfitShareSection({
  defaultValues,
}: ReferralProfitShareSectionProps) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()
  const baselineRef = useRef<FlatReferralProfitShareDefaults>(
    normalizeDefaults(defaultValues)
  )
  const baselineSerializedRef = useRef<string>(
    JSON.stringify(normalizeDefaults(defaultValues))
  )

  const formDefaults = useMemo(
    () => buildFormDefaults(defaultValues),
    [defaultValues]
  )
  const schema = useMemo(() => createReferralProfitShareSchema(t), [t])

  const form = useForm<
    ReferralProfitShareFormInput,
    unknown,
    ReferralProfitShareFormValues
  >({
    resolver: zodResolver(schema),
    defaultValues: formDefaults,
  })

  useResetForm(form, formDefaults)

  useEffect(() => {
    const normalized = normalizeDefaults(defaultValues)
    const serialized = JSON.stringify(normalized)
    if (serialized === baselineSerializedRef.current) return
    baselineRef.current = normalized
    baselineSerializedRef.current = serialized
  }, [defaultValues])

  const enabled = form.watch('referral_profit_share_setting.enabled')

  const onSubmit = async (values: ReferralProfitShareFormValues) => {
    const normalized = normalizeFormValues(values)
    const updates = (
      Object.keys(normalized) as Array<keyof FlatReferralProfitShareDefaults>
    ).filter((key) => normalized[key] !== baselineRef.current[key])

    if (updates.length === 0) {
      toast.info(t('No changes to save'))
      return
    }

    for (const key of updates) {
      await updateOption.mutateAsync({
        key,
        value: normalized[key],
      })
    }

    baselineRef.current = normalized
    baselineSerializedRef.current = JSON.stringify(normalized)
  }

  return (
    <SettingsSection title={t('Referral profit share')}>
      <Form {...form}>
        <SettingsForm onSubmit={form.handleSubmit(onSubmit)}>
          <SettingsPageFormActions
            onSave={form.handleSubmit(onSubmit)}
            isSaving={updateOption.isPending}
          />
          <p className='text-muted-foreground text-xs'>
            {t(
              'Pays an inviter a share of the platform profit on every request the invited user makes. Requests on channels without cost settings pay nothing, because their profit is unknown.'
            )}
          </p>

          <div className='grid grid-cols-1 gap-4 md:grid-cols-3'>
            <FormField
              control={form.control}
              name='referral_profit_share_setting.enabled'
              render={({ field }) => (
                <SettingsSwitchItem>
                  <SettingsSwitchContent>
                    <FormLabel>{t('Enable referral profit share')}</FormLabel>
                    <FormDescription>
                      {t('Off pays no profit share')}
                    </FormDescription>
                  </SettingsSwitchContent>
                  <FormControl>
                    <Switch
                      checked={field.value}
                      onCheckedChange={field.onChange}
                    />
                  </FormControl>
                </SettingsSwitchItem>
              )}
            />
            <FormField
              control={form.control}
              name='referral_profit_share_setting.ratio'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('Profit share ratio (%)')}</FormLabel>
                  <FormControl>
                    <Input
                      type='number'
                      min={0}
                      max={100}
                      step={1}
                      placeholder='30'
                      {...safeNumberFieldProps(field)}
                      disabled={!enabled}
                    />
                  </FormControl>
                  <FormDescription>
                    {t('Percentage of the platform profit paid to the inviter')}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name='referral_profit_share_setting.display_mode'
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t('User-side display')}</FormLabel>
                  <Select
                    items={[
                      { value: 'vague', label: t('A share of the profit') },
                      { value: 'percent', label: t('The exact percentage') },
                    ]}
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={!enabled}
                  >
                    <FormControl>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent alignItemWithTrigger={false}>
                      <SelectGroup>
                        <SelectItem value='vague'>
                          {t('A share of the profit')}
                        </SelectItem>
                        <SelectItem value='percent'>
                          {t('The exact percentage')}
                        </SelectItem>
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <FormDescription>
                    {t(
                      'Vague shows a share without the rate; the exact percentage shows the configured ratio'
                    )}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
