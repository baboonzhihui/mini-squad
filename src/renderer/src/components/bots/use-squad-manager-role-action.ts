import { useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  isBuiltinSquadRoleId,
  SquadRoleIdSchema,
  SquadRoleProfileSchema,
  type SquadRoleAction,
  type SquadRoleProfile
} from './squad-manager-contract'
import { squadManagerErrorMessage } from './squad-manager-errors'
import {
  isSquadRoleActionApplied,
  markSquadCardDismissed,
  markSquadRoleActionApplied
} from './squad-manager-messages'

export type RoleActionValidation = {
  valid: boolean
  errors: string[]
}

function validateRoleAction(action: SquadRoleAction): RoleActionValidation {
  const errors: string[] = []
  const seen = new Set<string>()
  if (action.operations.length === 0) {
    return { valid: false, errors: ['当前没有待应用的角色变更'] }
  }
  action.operations.forEach((op, index) => {
    const label = `第 ${index + 1} 项`
    const targetId = (op.action === 'upsert' ? op.role.id : op.roleId).toLowerCase()
    if (seen.has(targetId)) {
      errors.push(`${label}目标角色 id 重复：${op.action === 'upsert' ? op.role.id : op.roleId}`)
    }
    seen.add(targetId)

    if (op.action === 'upsert') {
      const builtin = isBuiltinSquadRoleId(op.role.id)
      if (builtin && op.role.source !== 'builtin') {
        errors.push(`${label}修改内置角色时 source 必须为 builtin：${op.role.id}`)
      }
      if (!builtin && op.role.source !== 'custom') {
        errors.push(`${label}自定义角色 source 必须为 custom：${op.role.id}`)
      }
      const checked = SquadRoleProfileSchema.safeParse({
        ...op.role,
        source: builtin ? 'builtin' : 'custom'
      })
      if (!checked.success) {
        const issue = checked.error.issues[0]
        const path = issue?.path.length ? `${issue.path.join('.')}: ` : ''
        errors.push(`${label} ${path}${issue?.message ?? '格式无效'}`)
      }
      return
    }
    if (!SquadRoleIdSchema.safeParse(op.roleId).success) {
      errors.push(`${label}角色 id 无效：${op.roleId}`)
    }
    if (isBuiltinSquadRoleId(op.roleId)) {
      errors.push(`${label}内置角色只读，不能删除：${op.roleId}`)
    }
  })
  return { valid: errors.length === 0, errors }
}

export function useSquadManagerRoleAction({
  saveRole,
  removeRole
}: {
  roles: readonly SquadRoleProfile[]
  saveRole: (role: SquadRoleProfile) => Promise<SquadRoleProfile>
  removeRole: (id: string) => Promise<void>
}) {
  const [roleAction, setRoleAction] = useState<SquadRoleAction | null>(null)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState<string | null>(null)

  const saveRoleRef = useRef(saveRole)
  const removeRoleRef = useRef(removeRole)
  const applyingRef = useRef(false)
  useEffect(() => {
    saveRoleRef.current = saveRole
    removeRoleRef.current = removeRole
  }, [removeRole, saveRole])

  const resetRoleAction = (): void => {
    setRoleAction(null)
    setApplyError(null)
  }

  const applyIncomingRoleAction = (incoming: SquadRoleAction): void => {
    if (isSquadRoleActionApplied(incoming.actionId)) {
      return
    }
    setRoleAction(incoming)
    setApplyError(null)
  }

  const updateUpsertRole = (index: number, nextRole: SquadRoleProfile): void => {
    setRoleAction((prev) =>
      prev
        ? {
            ...prev,
            operations: prev.operations.map((op, opIndex) =>
              opIndex === index && op.action === 'upsert'
                ? {
                    action: 'upsert',
                    role: {
                      ...nextRole,
                      source: isBuiltinSquadRoleId(nextRole.id) ? 'builtin' : 'custom'
                    }
                  }
                : op
            )
          }
        : prev
    )
    setApplyError(null)
  }

  const removeOperation = (index: number): void => {
    if (roleAction?.operations.length === 1) {
      markSquadCardDismissed(roleAction.actionId)
    }
    setRoleAction((prev) => {
      if (!prev) {
        return prev
      }
      const next = prev.operations.filter((_op, opIndex) => opIndex !== index)
      return next.length > 0 ? { ...prev, operations: next } : null
    })
    setApplyError(null)
  }

  const validation = useMemo(
    () => (roleAction ? validateRoleAction(roleAction) : null),
    [roleAction]
  )

  const handleConfirm = async (): Promise<void> => {
    if (!roleAction || applyingRef.current) {
      return
    }
    const checked = validateRoleAction(roleAction)
    if (!checked.valid) {
      toast.error(checked.errors[0] ?? '角色变更校验未通过，请检查后再提交')
      return
    }
    applyingRef.current = true
    setApplying(true)
    setApplyError(null)
    let savedCount = 0
    let deletedCount = 0
    try {
      for (const op of roleAction.operations) {
        if (op.action === 'upsert') {
          const parsed = SquadRoleProfileSchema.parse({
            ...op.role,
            source: isBuiltinSquadRoleId(op.role.id) ? 'builtin' : 'custom'
          })
          await saveRoleRef.current(parsed)
          savedCount += 1
        } else {
          await removeRoleRef.current(op.roleId)
          deletedCount += 1
        }
      }
      markSquadRoleActionApplied(roleAction.actionId)
      const parts: string[] = []
      if (savedCount > 0) {
        parts.push(`保存 ${savedCount} 个角色模板`)
      }
      if (deletedCount > 0) {
        parts.push(`删除 ${deletedCount} 个角色模板`)
      }
      toast.success(`已更新全局角色库：${parts.join('，')}`)
      applyingRef.current = false
      setApplying(false)
      setRoleAction(null)
    } catch (err) {
      const message = squadManagerErrorMessage(err)
      applyingRef.current = false
      setApplying(false)
      setApplyError(message)
      toast.error(message)
    }
  }

  const cancelRoleAction = (): void => {
    if (applyingRef.current) {
      return
    }
    if (roleAction) {
      markSquadCardDismissed(roleAction.actionId)
    }
    resetRoleAction()
  }

  return {
    roleAction,
    validation,
    applying,
    applyError,
    applyIncomingRoleAction,
    resetRoleAction,
    updateUpsertRole,
    removeOperation,
    handleConfirm,
    cancelRoleAction
  }
}
