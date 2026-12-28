export const SQUAD_HANDOFF_FIELDS = [
  'goal',
  'completed',
  'changedFiles',
  'nextAction',
  'constraints',
  'acceptanceCriteria'
] as const

export type SquadHandoffField = (typeof SQUAD_HANDOFF_FIELDS)[number]

/** 各字段认得的写法，含模型实际写出来的几种。 */
export const FIELD_LABEL_MAP: readonly { field: SquadHandoffField; labels: readonly string[] }[] = [
  { field: 'goal', labels: ['目标', 'goal'] },
  { field: 'completed', labels: ['已完成', '完成情况', 'completed'] },
  {
    field: 'changedFiles',
    labels: [
      '变更文件',
      '修改文件',
      '改动文件',
      '涉及文件',
      'changedFiles',
      'changed_files',
      'changed files'
    ]
  },
  {
    field: 'nextAction',
    labels: ['待接力事项', '下一步', 'nextAction', 'next_action', 'next action']
  },
  { field: 'constraints', labels: ['约束与边界', '约束', 'constraints'] },
  {
    field: 'acceptanceCriteria',
    labels: ['验收标准', 'acceptanceCriteria', 'acceptance_criteria', 'acceptance criteria']
  }
]
