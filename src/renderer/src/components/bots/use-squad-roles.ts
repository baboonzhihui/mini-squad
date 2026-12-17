import { useCallback, useEffect, useRef, useState } from 'react'
import {
  deleteSquadRole,
  listSquadRoles,
  saveSquadRole,
  type SquadRoleProfile
} from './squad-manager-contract'
import { squadManagerErrorMessage } from './squad-manager-errors'

export type SquadRolesState = {
  roles: readonly SquadRoleProfile[]
  loading: boolean
  error: string | null
  refresh: () => Promise<void>
  saveRole: (role: SquadRoleProfile) => Promise<SquadRoleProfile>
  removeRole: (id: string) => Promise<void>
}

function upsertRole(
  roles: readonly SquadRoleProfile[],
  saved: SquadRoleProfile
): SquadRoleProfile[] {
  const index = roles.findIndex((role) => role.id === saved.id)
  if (index === -1) {
    return [...roles, saved]
  }
  return roles.map((role) => (role.id === saved.id ? saved : role))
}

/** One shared read of the global role library (builtin + custom), kept fresh after save/delete. */
export function useSquadRoles(): SquadRolesState {
  const [roles, setRoles] = useState<readonly SquadRoleProfile[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const requestSeq = useRef(0)

  const refresh = useCallback(async (): Promise<void> => {
    const seq = ++requestSeq.current
    setLoading(true)
    try {
      const loaded = await listSquadRoles()
      if (seq !== requestSeq.current) {
        return
      }
      setRoles(loaded)
      setError(null)
    } catch (err) {
      if (seq !== requestSeq.current) {
        return
      }
      setError(squadManagerErrorMessage(err))
    } finally {
      if (seq === requestSeq.current) {
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    void refresh()
    return () => {
      requestSeq.current += 1
    }
  }, [refresh])

  const saveRole = useCallback(async (role: SquadRoleProfile): Promise<SquadRoleProfile> => {
    const saved = await saveSquadRole(role)
    setRoles((current) => upsertRole(current, saved))
    setError(null)
    return saved
  }, [])

  const removeRole = useCallback(async (id: string): Promise<void> => {
    await deleteSquadRole(id)
    setRoles((current) => current.filter((role) => role.id !== id))
    setError(null)
  }, [])

  return { roles, loading, error, refresh, saveRole, removeRole }
}
