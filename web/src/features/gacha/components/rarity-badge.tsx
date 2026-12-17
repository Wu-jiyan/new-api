import { cn } from '@/lib/utils'

import { RARITY_CARD_CLASS, RARITY_TEXT_CLASS, rarityName } from '../level'

/**
 * 抽卡稀有度角标（N / R / SR / SSR / UR）。模型档位已改为 D..EX，
 * 抽卡相关的界面必须用这个组件，不能用模型档位的 RatingBadge。
 */
export function RarityBadge(props: { rarity?: string; className?: string }) {
  const rarity = rarityName(props.rarity)
  return (
    <span
      className={cn(
        'rounded border px-1.5 py-0.5 text-[10px] font-bold leading-none',
        RARITY_CARD_CLASS[rarity] ?? RARITY_CARD_CLASS.N,
        RARITY_TEXT_CLASS[rarity] ?? RARITY_TEXT_CLASS.N,
        props.className
      )}
    >
      {rarity}
    </span>
  )
}
