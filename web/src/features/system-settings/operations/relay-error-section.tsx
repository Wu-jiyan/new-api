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
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import * as z from 'zod'

import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormLabel,
} from '@/components/ui/form'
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

const PASSTHROUGH_UPSTREAM_ERROR_KEY =
  'relay_error_setting.passthrough_upstream_error'

const relayErrorSchema = z.object({
  passthroughUpstreamError: z.boolean(),
})

type RelayErrorFormValues = z.infer<typeof relayErrorSchema>

type RelayErrorSectionProps = {
  defaultValues: RelayErrorFormValues
}

export function RelayErrorSection({ defaultValues }: RelayErrorSectionProps) {
  const { t } = useTranslation()
  const updateOption = useUpdateOption()

  const form = useForm<RelayErrorFormValues>({
    resolver: zodResolver(relayErrorSchema),
    defaultValues,
  })

  useResetForm(form, defaultValues)

  const onSubmit = async (values: RelayErrorFormValues) => {
    if (
      values.passthroughUpstreamError === defaultValues.passthroughUpstreamError
    ) {
      toast.info(t('No changes to save'))
      return
    }

    await updateOption.mutateAsync({
      key: PASSTHROUGH_UPSTREAM_ERROR_KEY,
      value: values.passthroughUpstreamError,
    })
  }

  return (
    <SettingsSection title={t('Upstream error pass-through')}>
      <Form {...form}>
        <SettingsForm onSubmit={form.handleSubmit(onSubmit)}>
          <SettingsPageFormActions
            onSave={form.handleSubmit(onSubmit)}
            isSaving={updateOption.isPending}
          />
          <FormField
            control={form.control}
            name='passthroughUpstreamError'
            render={({ field }) => (
              <SettingsSwitchItem>
                <SettingsSwitchContent>
                  <FormLabel>
                    {t('Pass upstream error messages to clients unchanged')}
                  </FormLabel>
                  <FormDescription>
                    {t(
                      'When off, clients receive only the upstream HTTP status code and a fixed message; this avoids leaking the upstream provider and keeps error wording consistent'
                    )}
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
        </SettingsForm>
      </Form>
    </SettingsSection>
  )
}
