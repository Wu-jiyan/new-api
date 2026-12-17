import {
  isModelGrade,
  MODEL_GRADE_FALLBACK_BADGE,
  MODEL_GRADE_STYLES,
} from '@/features/model-rating/grades'
import { cn } from '@/lib/utils'

/**
 * 模型档位角标（D / C / B / A / S / SS / SSS / EX）。配色取自
 * features/model-rating/grades，全站唯一来源。
 *
 * 后端返回未知档位时按中性角标显示原字母，而不是渲染成空白：空白会让读者以为
 * 这个模型「没有档位」，实际上只是前端不认识这个值。
 */
export function RatingBadge(props: { rating?: string; className?: string }) {
  const rating = props.rating?.trim()
  if (!rating) return null
  const badge = isModelGrade(rating)
    ? MODEL_GRADE_STYLES[rating].badge
    : MODEL_GRADE_FALLBACK_BADGE
  return (
    <span
      className={cn(
        'rounded px-1.5 py-0.5 text-[10px] font-bold leading-none',
        badge,
        props.className
      )}
    >
      {rating}
    </span>
  )
}
