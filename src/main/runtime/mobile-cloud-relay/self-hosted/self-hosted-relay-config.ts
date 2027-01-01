import { createPrivateKey, sign, type KeyObject } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { OrcaCloudAuthConfig } from '../../../orca-profiles/cloud-auth/profile-cloud-auth-config'
import { isDeviceManaged } from '../../../orca-profiles/managed-policy/managed-policy-state'

// Fixed identity: relay validates these claims against the host challenge transcript.
export const SELF_HOSTED_RELAY_IDENTITY = {
  userId: 'orca-self-hosted-user',
  profileId: 'orca-self-hosted-profile',
  organizationId: 'orca-self-hosted-org'
} as const

export const SELF_HOSTED_RELAY_ACCESS_TOKEN = 'self-hosted-relay'

const DEFAULT_KEY_ID = 'orca-relay-host-1'
const DEFAULT_TOKEN_TTL_MS = 5 * 60 * 1000
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

export type SelfHostedRelayConfig = {
  relayDirectorUrl: string
  issuer: string
  keyId: string
  privateKey: KeyObject
  tokenTtlMs: number
}

function canonicalOrigin(value: string | undefined, name: string): string {
  const trimmed = value?.trim()
  if (!trimmed) {
    throw new Error(`${name} is required for self-hosted relay`)
  }
  const url = new URL(trimmed)
  if (url.origin !== trimmed) {
    throw new Error(`${name} must be an origin without a path`)
  }
  if (
    url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && LOOPBACK_HOSTS.has(url.hostname))
  ) {
    throw new Error(`${name} must use HTTPS outside loopback`)
  }
  return trimmed
}

async function readPrivateKeyPem(raw: string): Promise<string> {
  const value = raw.trim()
  if (value.includes('-----BEGIN')) {
    return value.includes('\\n') ? value.replace(/\\n/g, '\n') : value
  }
  return await readFile(value, 'utf8')
}

function base64Url(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url')
}

/** Enabled by ORCA_RELAY_HOST_KEY; managed devices keep the first-party endpoints. */
export function isSelfHostedRelayActive(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.ORCA_RELAY_HOST_KEY?.trim()) && !isDeviceManaged()
}

export async function getSelfHostedRelayConfig(
  env: NodeJS.ProcessEnv = process.env
): Promise<SelfHostedRelayConfig | null> {
  const rawKey = env.ORCA_RELAY_HOST_KEY?.trim()
  if (!rawKey || isDeviceManaged()) {
    return null
  }
  const relayDirectorUrl = canonicalOrigin(env.ORCA_RELAY_URL, 'ORCA_RELAY_URL')
  const issuer = canonicalOrigin(
    env.ORCA_RELAY_AUTH_ISSUER ?? env.ORCA_RELAY_URL,
    'ORCA_RELAY_AUTH_ISSUER'
  )
  const keyId = env.ORCA_RELAY_HOST_KEY_ID?.trim() || DEFAULT_KEY_ID
  const privateKey = createPrivateKey(await readPrivateKeyPem(rawKey))
  if (
    privateKey.asymmetricKeyType !== 'ec' ||
    privateKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
  ) {
    throw new Error('ORCA_RELAY_HOST_KEY must be an EC P-256 (prime256v1) private key')
  }
  return { relayDirectorUrl, issuer, keyId, privateKey, tokenTtlMs: DEFAULT_TOKEN_TTL_MS }
}

export function selfHostedRelayAuthConfig(config: SelfHostedRelayConfig): OrcaCloudAuthConfig {
  const endpoint = (path: string): string => `${config.relayDirectorUrl}${path}`
  return {
    apiBaseUrl: config.relayDirectorUrl,
    authorizeEndpoint: endpoint('/v1/desktop/auth/authorize'),
    sessionEndpoint: endpoint('/v1/desktop/auth/session'),
    refreshEndpoint: endpoint('/v1/desktop/auth/refresh'),
    capabilitiesEndpoint: endpoint('/v1/desktop/auth/capabilities'),
    profileEndpoint: endpoint('/v1/desktop/auth/profile'),
    orgEndpoint: endpoint('/v1/desktop/auth/org'),
    logoutEndpoint: endpoint('/v1/desktop/auth/logout'),
    relayTokenEndpoint: endpoint('/v1/desktop/auth/relay-token'),
    connectorTokenEndpoint: endpoint('/v1/desktop/auth/connector-token'),
    relayDirectorUrl: config.relayDirectorUrl,
    clientId: 'orca-desktop',
    scope: 'openid profile email offline_access'
  }
}

export function signSelfHostedRelayToken(
  config: SelfHostedRelayConfig,
  relayHostId: string,
  now: number = Date.now()
): { relayToken: string; expiresAt: number } {
  const expiresAt = now + config.tokenTtlMs
  const header = base64Url(JSON.stringify({ alg: 'ES256', typ: 'JWT', kid: config.keyId }))
  const payload = base64Url(
    JSON.stringify({
      iss: config.issuer,
      aud: 'orca-relay',
      sub: SELF_HOSTED_RELAY_IDENTITY.userId,
      prof: SELF_HOSTED_RELAY_IDENTITY.profileId,
      org: SELF_HOSTED_RELAY_IDENTITY.organizationId,
      relayHostId,
      purpose: 'host-control',
      iat: Math.floor(now / 1000),
      exp: Math.floor(expiresAt / 1000)
    })
  )
  const signature = sign('sha256', Buffer.from(`${header}.${payload}`), {
    key: config.privateKey,
    dsaEncoding: 'ieee-p1363'
  })
  return { relayToken: `${header}.${payload}.${base64Url(signature)}`, expiresAt }
}
