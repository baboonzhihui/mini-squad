import { defineMethod } from '../../../core'
import { BitbucketConnectParams } from '../../../../../../shared/rpc-contract/source-control/bitbucket-params'
import {
  type BitbucketConnectionStatus,
  bitbucketConnectFailure
} from '../../../../../../shared/bitbucket/bitbucket-credentials'

const DISCONNECTED_BITBUCKET_STATUS: BitbucketConnectionStatus = {
  configured: false,
  credentialProtection: null,
  source: 'none',
  account: null,
  authMode: null,
  email: null,
  baseUrl: null
}

export const BITBUCKET_METHODS = [
  defineMethod({
    name: 'bitbucket.connect',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: BitbucketConnectParams,
    handler: async () => bitbucketConnectFailure('invalidInput')
  }),
  defineMethod({
    name: 'bitbucket.disconnect',
    permission: 'accounts-admin',
    share: 'not-shared',
    params: null,
    handler: async () => ({ ok: true as const })
  }),
  defineMethod({
    name: 'bitbucket.status',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: async () => DISCONNECTED_BITBUCKET_STATUS
  })
]
