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
import { useTranslation } from 'react-i18next'

interface StatsProps {
  className?: string
}

interface StatItem {
  value: string
  label: string
}

export function Stats(_props: StatsProps) {
  const { t } = useTranslation()

  // Selling points that hold for this hosted service: no counts of upstream
  // services or models that drift from what the site actually offers.
  const stats: StatItem[] = [
    { value: t('1 key'), label: t('GPT, Claude, Gemini, DeepSeek and more') },
    { value: 'OpenAI', label: t('Compatible API protocol') },
    {
      value: t('Usage-based billing'),
      label: t('Transparent pricing and group rates'),
    },
    {
      value: 'auto',
      label: t('Optional automatic group routing and cross-group retry'),
    },
  ]

  return (
    <div className='border-border/40 bg-muted/10 relative z-10 border-y'>
      <div className='mx-auto max-w-6xl px-6 py-10 md:py-12'>
        <div className='grid grid-cols-2 gap-8 md:grid-cols-4 md:gap-12'>
          {stats.map((s) => (
            <div
              key={s.label}
              className='flex flex-col items-center text-center'
            >
              <span className='text-2xl font-bold tracking-tight md:text-3xl'>
                {s.value}
              </span>
              <span className='text-muted-foreground mt-1.5 text-xs'>
                {s.label}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
