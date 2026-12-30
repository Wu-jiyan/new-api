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
import { useQuery } from '@tanstack/react-query'
import { useMemo } from 'react'

import { useStatus } from '@/hooks/use-status'
import { requireServerSuccess } from '@/lib/server-error-message'

import { getPricing } from '../api'
import {
  getAutoChainForcedPrice,
  getAutoChainRatio,
} from '../lib/model-helpers'

export function usePricingData(enabled = true) {
  const { status } = useStatus()

  const { data, isLoading, isError, isFetching, error, refetch } = useQuery({
    queryKey: ['pricing'],
    queryFn: async () => requireServerSuccess(await getPricing()),
    staleTime: 5 * 60 * 1000,
    enabled,
    // A pricing outage is shown immediately with an inline retry instead of
    // waiting through the global exponential retry budget.
    retry: 0,
    meta: { errorToast: false },
  })

  // Ensure rates never reach zero to prevent division errors
  const priceRate = useMemo(
    () => Math.max((status?.price as number) ?? 1, 0.001),
    [status?.price]
  )
  const usdExchangeRate = useMemo(
    () => Math.max((status?.usd_exchange_rate as number) ?? priceRate, 0.001),
    [status?.usd_exchange_rate, priceRate]
  )

  const models = useMemo(() => {
    if (!data?.data || !data?.vendors) return []

    const vendorMap = new Map(data.vendors.map((v) => [v.id, v]))
    const autoChain = data.auto_group_chain ?? []

    return data.data.map((model) => {
      const vendor = model.vendor_id
        ? vendorMap.get(model.vendor_id)
        : undefined
      return {
        ...model,
        key: model.model_name,
        vendor_name: vendor?.name,
        vendor_icon: vendor?.icon,
        vendor_description: vendor?.description,
        group_ratio: data.group_ratio,
        // 全部分组时的展示价只在自动分组链内取最低：链外的免费/福利分组
        // 不应把模型广场的默认价格拉成免费。链未配置或模型不在链内时为
        // undefined，退回原来的「所有分组取最低」。
        auto_chain_ratio: getAutoChainRatio(model, autoChain, data.group_ratio),
        auto_chain_forced_price: getAutoChainForcedPrice(
          model,
          autoChain,
          data.group_forced_price
        ),
      }
    })
  }, [data])

  return {
    models,
    vendors: data?.vendors ?? [],
    groupRatio: data?.group_ratio ?? {},
    groupForcedPrice: data?.group_forced_price ?? {},
    usableGroup: data?.usable_group ?? {},
    groupMeta: data?.group_meta ?? {},
    groupVendors: data?.group_vendors ?? {},
    vendorCollections: data?.vendor_collections ?? {},
    vendorIcons: data?.vendor_icons ?? {},
    endpointMap: data?.supported_endpoint ?? {},
    autoGroups: data?.auto_groups ?? [],
    autoGroupChain: data?.auto_group_chain ?? [],
    defaults: data?.defaults,
    filterDefaults: data?.filter_defaults,
    originalPriceSettings: data?.original_price_settings,
    modelOrder: data?.model_order,
    isLoading,
    isError,
    isFetching,
    hasData: data !== undefined,
    error,
    refetch,
    priceRate,
    usdExchangeRate,
  }
}
