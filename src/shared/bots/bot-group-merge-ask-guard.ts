// Guards against asking the owner whether to merge a group's own code copy through ordinary
// `ask_owner` / `bots.items.set --ask` questions instead of `merge_changes`.

export const GROUP_MERGE_ASK_REFUSAL =
  "Don't ask whether to merge this group's changes with ask_owner. Call `merge_changes` directly (or `orca squad room merge`); it shows the one formal merge confirmation and merges once your owner agrees."

type MergeAskQuestionLike = {
  prompt: string
  options?: readonly { label: string }[]
}

const MERGE_WORD = /合并|合入|\bmerge\b/iu
const EXPLICIT_CODE_TARGET =
  /主分支|当前分支|分支|代码副本|工作区副本|改动合并|合并回|合入|合并到\s*(?:main|master|dev|develop|release)\b|\b(?:into|to)\s+(?:main|master|dev|develop|release)\b|\b(?:this|the)\s+(?:group'?s?\s+)?(?:branch|changes|copy|work)\b/iu
const NON_CODE_TARGET =
  /列表|按钮|单元格|表格|字段|菜单|卡片|页面|标签|栏目|弹窗|文案|文档|目录|文件|数据|记录|配置|待办|群组|群聊|消息|\b(?:list|lists|button|buttons|cell|cells|table|tables|column|columns|field|fields|menu|card|page|tab|tabs|item|items|record|records|config|todo|todos|pr|prs)\b/iu
const YES_MERGE_OPTION = /合并|合入|\bmerge\b/iu
const NON_CODE_OPTION =
  /合并显示|合并成|合并单元格|合并列表|\bmerge\s+(?:into\s+one|together|cells|rows|lists|tables|two)\b/iu
const NO_MERGE_OPTION =
  /先不|暂不|暂时不|稍后|不合并|先留|留在这|留着|别合|不要合|\b(?:not\s+yet|don['’]t\s+merge|do\s+not\s+merge|hold\s+off|wait|later|keep\s+(?:it\s+|them\s+)?(?:in\s+(?:this|the)\s+(?:group|branch|copy)|on\s+(?:this|the)\s+branch))\b/iu

/** True when any question asks whether to merge this group's changes/branch with merge vs. defer options. */
export function looksLikeGroupMergeQuestion(questions: readonly MergeAskQuestionLike[]): boolean {
  return questions.some(({ prompt, options }) => {
    if (!MERGE_WORD.test(prompt)) {
      return false
    }
    if (NON_CODE_TARGET.test(prompt) && !EXPLICIT_CODE_TARGET.test(prompt)) {
      return false
    }
    if (!options || options.length < 2) {
      return false
    }
    const labels = options.map((option) => option.label.trim())
    const hasYes = labels.some(
      (label) =>
        YES_MERGE_OPTION.test(label) && !NO_MERGE_OPTION.test(label) && !NON_CODE_OPTION.test(label)
    )
    const hasNo = labels.some((label) => NO_MERGE_OPTION.test(label))
    return hasYes && hasNo
  })
}
