/**
 * 模型档位阶梯（D → EX）。档位不是绝对分数线：后端按分数在全体已评分模型中的
 * 名次百分比分档，同一分数在不同榜单环境下可能落到不同档位，所以前端只展示和
 * 筛选后端返回的档位，绝不自行推导。
 *
 * 本文件是档位的唯一配色来源：角标、纯文本分数、筛选器都从这里取样式。此前
 * 颜色表在角标、分数文字、档位常量里各存一份，改一处就会前后不一致。
 *
 * 注意与抽卡卡面稀有度（N / R / SR / SSR / UR）区分：那是游戏玩法，后端在抽卡
 * 接口上返回，样式由 features/gacha 自己维护，不随档位改名而变。
 */

export const MODEL_GRADES = [
  'D',
  'C',
  'B',
  'A',
  'S',
  'SS',
  'SSS',
  'EX',
] as const

export type ModelGrade = (typeof MODEL_GRADES)[number]

/** 档位强弱顺序，D=0、EX=7；用于比较与排序，不参与配色。 */
export const MODEL_GRADE_RANK: Record<ModelGrade, number> = {
  D: 0,
  C: 1,
  B: 2,
  A: 3,
  S: 4,
  SS: 5,
  SSS: 6,
  EX: 7,
}

export interface ModelGradeStyle {
  /** 角标底色与前景色：暗底配白字、亮底配深字，均满足正文 4.5:1。 */
  badge: string
  /** 纯文本场景的文字色（正文大小），明暗主题各一档。 */
  text: string
}

/**
 * 档位配色：色相随档位依次抬升（灰 → 青 → 蓝 → 靛 → 紫 → 金 → 玫红），
 * 而不是同一色相调明度，弱色觉下也能按色相读出强弱。EX 另加金边与辉光。
 */
export const MODEL_GRADE_STYLES: Record<ModelGrade, ModelGradeStyle> = {
  D: {
    badge: 'bg-slate-500 text-white',
    text: 'text-slate-600 dark:text-slate-400',
  },
  C: {
    badge: 'bg-zinc-400 text-zinc-950',
    text: 'text-zinc-600 dark:text-zinc-400',
  },
  B: {
    badge: 'bg-teal-700 text-white',
    text: 'text-teal-700 dark:text-teal-400',
  },
  A: {
    badge: 'bg-blue-600 text-white',
    text: 'text-blue-600 dark:text-blue-400',
  },
  S: {
    badge: 'bg-indigo-600 text-white',
    text: 'text-indigo-600 dark:text-indigo-400',
  },
  SS: {
    badge: 'bg-violet-600 text-white',
    text: 'text-violet-600 dark:text-violet-400',
  },
  SSS: {
    // 金色底用过白字更好认；底色压到 amber-700 才够白字对比度（约 4.9:1）。
    badge: 'bg-amber-700 text-white ring-1 ring-amber-400/70',
    text: 'text-amber-700 dark:text-amber-400',
  },
  EX: {
    badge:
      'bg-gradient-to-r from-rose-600 to-pink-600 text-white ring-1 ring-amber-400 shadow-[0_0_10px_rgba(244,63,94,0.45)]',
    text: 'text-rose-600 dark:text-rose-400',
  },
}

/**
 * 后端返回未知档位（旧数据、第三方数据）时的中性角标样式。渲染成空白会让读者
 * 分不清「没有档位」和「档位取不到」，所以保留字母、只换成中性配色。
 */
export const MODEL_GRADE_FALLBACK_BADGE = 'bg-muted text-muted-foreground'

export function isModelGrade(value: string): value is ModelGrade {
  return (MODEL_GRADES as readonly string[]).includes(value)
}
