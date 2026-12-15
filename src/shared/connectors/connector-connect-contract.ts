import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

// Local type mirror of connector connect/redeem messages (de-coupled from removed cloud/ package).

export const CONNECTOR_CONNECT_INSTALL_OUTCOMES = [
  'installed',
  'needs_admin',
  'requested',
  'none'
] as const

export const ConnectorConnectRedeemSchema = lazyZodSchema(() =>
  z.object({
    identity: z.object({
      userId: z.string().min(1),
      name: z.string(),
      handle: z.string(),
      email: z.string().optional()
    }),
    workspace: z.object({ id: z.string().min(1), name: z.string(), urlKey: z.string() }).optional(),
    install: z.enum(CONNECTOR_CONNECT_INSTALL_OUTCOMES),
    sealedLogin: z.string().min(1).optional()
  })
)

export type ConnectorConnectRedeem = z.infer<typeof ConnectorConnectRedeemSchema>
export type ConnectorConnectInstallOutcome = (typeof CONNECTOR_CONNECT_INSTALL_OUTCOMES)[number]
