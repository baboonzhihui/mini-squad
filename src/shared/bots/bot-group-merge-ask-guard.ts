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
  /(?:合并|合入)(?:到|进|回)\s*(?:项目|仓库|主分支|当前分支|分支|代码库|main|master|dev|develop|release)|(?:代码|改动|提交|分支|工作区|这个群|本群).{0,8}(?:合并|合入)|(?:合并|合入)(?:代码|改动|分支|工作区|这个群|本群)|\bmerge\b[^?]{0,30}\b(?:into|to|back\s+into)\s+(?:main|master|dev|develop|release|the\s+project|the\s+repo(?:sitory)?|the\s+main\s+branch|base\s+branch)\b|\bmerge\s+(?:this|the)\s+(?:group'?s?\s+)?(?:branch|changes|copy|work|commits)\b|\b(?:this|the)\s+(?:group'?s?\s+)?(?:branch|changes|copy|work|commits)\b[^?]{0,20}\bmerge\b/iu
const NON_CODE_NOUN =
  '(?:列表|按钮|单元格|表格|字段|菜单|卡片|页面|标签|栏目|弹窗|文案|文档|目录|文件|数据|记录|配置|待办|群组|群聊|消息|样式|组件|接口|lists?|buttons?|cells?|tables?|columns?|fields?|menus?|cards?|pages?|tabs?|items?|records?|configs?|todos?|prs?)'
const NON_CODE_MERGE_OBJECT = new RegExp(
  `${NON_CODE_NOUN}\\s*(?:要|一起|的)?(?:合并|合入)|(?:合并|合入)\\s*(?:这|那)?(?:[一两二三四五六七八九十\\d]+\\s*[个条项行列表张组处])?\\s*${NON_CODE_NOUN}|合并显示|合并成|\\bmerge\\s+(?:(?:these|those|the|both|two|\\d+)\\s+)*${NON_CODE_NOUN}\\b|\\bmerge\\s+(?:into\\s+one|together)\\b`,
  'iu'
)
const STANDALONE_MERGE_OPTION =
  /^(?:(?:现在|直接|立刻|立即)\s*)?(?:合并|合入)(?:(?:到|进|回)\s*\S+)?(?:吧)?$|^merge(?:\s+now|\s+(?:into|to)\s+\S+)?$/iu

/** True when any question asks whether to merge this group's changes/branch instead of calling `merge_changes`. */
export function looksLikeGroupMergeQuestion(questions: readonly MergeAskQuestionLike[]): boolean {
  return questions.some(({ prompt, options }) => {
    if (!MERGE_WORD.test(prompt)) {
      return false
    }
    if (EXPLICIT_CODE_TARGET.test(prompt)) {
      return true
    }
    if (NON_CODE_MERGE_OBJECT.test(prompt)) {
      return false
    }
    if (!options || options.length === 0) {
      return false
    }
    return options.some((option) => STANDALONE_MERGE_OPTION.test(option.label.trim()))
  })
}
