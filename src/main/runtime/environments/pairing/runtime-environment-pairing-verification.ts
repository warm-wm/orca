import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'
import {
  pairedRuntimeConnectionFromOffer,
  type PairedRuntimeConnection
} from '../../../../shared/remote-runtime/pairing/paired-runtime-connection'
import {
  isRuntimeRelayEndpoint,
  withTestRelayReach
} from '#shared/remote-runtime/pairing/runtime-relay-endpoint'
import { RemoteRuntimeSharedControlConnection } from '#shared/remote-runtime/control/remote-runtime-shared-control-connection'
import type {
  RuntimeOrchestrationEnvelope,
  RuntimeRpcResponse
} from '#shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { RuntimeCapability } from '#shared/remote-runtime/protocol/protocol-version'
import { relayControlChannelOpener } from '../connections/runtime-environment-relay-link'
import { remoteRuntimeOneLinkAllowed } from '../connections/runtime-environment-one-link'
import {
  addOrUpdateEnvironmentFromPairingCode,
  resolveEnvironment,
  updateEnvironmentFromPairingCode
} from '../../../../shared/remote-runtime/host-store/runtime-environment-store'
import { RuntimeEnvironmentStoreError } from '../../../../shared/remote-runtime/host-store/runtime-environment-store-records'
import {
  parseHostAccessLink,
  type ParsedHostAccessLink
} from '../../../../shared/remote-runtime/pairing/remote-pairing-address'
import {
  verifyRemotePairingRuntimeStatus,
  type RemotePairingFailure,
  type VerifyAndAddRuntimeEnvironmentResult
} from '../../../../shared/remote-runtime/pairing/remote-pairing-verification'
import { RemoteRuntimeClientError } from '../../../../shared/remote-runtime/remote-runtime-client-error'
import { exchangeSavedEnvironmentPairing } from '../../../../shared/remote-runtime/host-store/runtime-environment-pairing-exchange'
import { sendRemoteRuntimeRequestOnSocket } from '../../../../shared/remote-runtime/requests/remote-runtime-request-socket'
import { ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES } from '../../../../shared/remote-runtime/protocol/electron-remote-runtime-client-capabilities'
import {
  getPreferredPairingOffer,
  isEphemeralVmRuntimeEnvironment,
  redactRuntimeEnvironment
} from '../../../../shared/remote-runtime/host-catalog/runtime-environments'
import type { RuntimeStatus } from '../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import {
  remoteServerPairingFailureText,
  type RemoteServerPairingFailureCode
} from '../../../../shared/remote-runtime/pairing/remote-server-pairing-failure-copy'

type VerifyAndAddRuntimeEnvironmentArgs = {
  name: string
  pairingCode: string
  allowLoopback?: boolean
}

type VerifiedPairingCode = {
  ok: true
  link: ParsedHostAccessLink
  runtimeStatus: RuntimeStatus
}

const STATUS_PROBE_TIMEOUT_MS = 15_000
const RELAY_STATUS_PROBE_TIMEOUT_MS = 30_000

async function sendRemoteRuntimeRequestOnRelay<TResult>(
  connection: PairedRuntimeConnection,
  method: string,
  params: unknown,
  timeoutMs: number,
  envelope?: RuntimeOrchestrationEnvelope,
  validateStatus?: (response: RuntimeRpcResponse<RuntimeStatus>) => void,
  signal?: AbortSignal,
  clientCapabilities?: readonly RuntimeCapability[]
): Promise<RuntimeRpcResponse<TResult>> {
  const openChannel = relayControlChannelOpener(connection, () =>
    remoteRuntimeOneLinkAllowed('relay-pairing', connection)
  )
  const control = new RemoteRuntimeSharedControlConnection(connection, {
    clientCapabilities,
    ...(openChannel ? { openChannel } : {})
  })
  try {
    if (validateStatus) {
      validateStatus(
        await control.request<Extract<RpcResultByMethod['status.get'], RuntimeStatus>>(
          'status.get',
          undefined,
          timeoutMs,
          envelope,
          signal
        )
      )
    }
    return await control.request<TResult>(method, params, timeoutMs, envelope, signal)
  } finally {
    control.close()
  }
}

async function requestRuntimeStatus(
  connection: PairedRuntimeConnection
): Promise<RuntimeRpcResponse<RuntimeStatus>> {
  if (isRuntimeRelayEndpoint(connection.endpoint)) {
    return await sendRemoteRuntimeRequestOnRelay<
      Extract<RpcResultByMethod['status.get'], RuntimeStatus>
    >(
      connection,
      'status.get',
      undefined,
      RELAY_STATUS_PROBE_TIMEOUT_MS,
      undefined,
      undefined,
      undefined,
      ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES
    )
  }
  return await sendRemoteRuntimeRequestOnSocket<
    Extract<RpcResultByMethod['status.get'], RuntimeStatus>
  >(
    connection,
    'status.get',
    undefined,
    STATUS_PROBE_TIMEOUT_MS,
    undefined,
    undefined,
    undefined,
    ELECTRON_REMOTE_RUNTIME_CLIENT_CAPABILITIES,
    undefined,
    undefined
  )
}

/** Proves a pairing link reaches a compatible host that accepts it, without saving anything. */
async function verifyPairingCode(
  pairingCode: string,
  allowLoopback: boolean | undefined
): Promise<VerifiedPairingCode | RemotePairingFailure> {
  const parsed = parseHostAccessLink(pairingCode)
  if (!parsed.ok) {
    return { ok: false, kind: 'access-link-invalid', message: parsed.message }
  }
  if (parsed.value.endpointKind === 'loopback' && !allowLoopback) {
    return {
      ok: false,
      kind: 'host-unreachable',
      message: 'This access link points back to this device.'
    }
  }
  if (
    parsed.value.endpointKind === 'relay' &&
    !isRuntimeRelayEndpoint(parsed.value.pairing.endpoint)
  ) {
    return {
      ok: false,
      kind: 'host-unreachable',
      message:
        'Orca Relay pairing is unavailable in this build. Run an unpackaged development build with ORCA_TEST_RUNTIME_RELAY_PAIRING=1.'
    }
  }
  try {
    const response = await requestRuntimeStatus(
      pairedRuntimeConnectionFromOffer(parsed.value.pairing)
    )
    if (!response.ok) {
      return {
        ok: false,
        kind: 'connection-interrupted',
        message: response.error.message
      }
    }
    const statusVerification = verifyRemotePairingRuntimeStatus(response.result)
    if (!statusVerification.ok) {
      return statusVerification
    }
    return {
      ok: true,
      link: parsed.value,
      runtimeStatus: statusVerification.runtimeStatus
    }
  } catch (error) {
    return classifyPairingVerificationError(error, parsed.value.displayEndpoint)
  }
}

export async function verifyAndAddRuntimeEnvironmentFromPairingCode(
  userDataPath: string,
  args: VerifyAndAddRuntimeEnvironmentArgs
): Promise<VerifyAndAddRuntimeEnvironmentResult> {
  const pairingCode = withTestRelayReach(args.pairingCode)
  const verified = await verifyPairingCode(pairingCode, args.allowLoopback)
  if (!verified.ok) {
    return verified
  }
  const { link, runtimeStatus } = verified
  const usesSshTunnel = link.endpointKind === 'loopback' && args.allowLoopback === true
  let outcome: Awaited<ReturnType<typeof addOrUpdateEnvironmentFromPairingCode>>
  try {
    outcome = await addOrUpdateEnvironmentFromPairingCode(userDataPath, {
      ...args,
      pairingCode,
      // Only a verified key match permits updating an existing server identity.
      runtimeId: runtimeStatus.runtimeId,
      hostPlatform: runtimeStatus.hostPlatform,
      ...(usesSshTunnel ? { connectionDependency: 'ssh-tunnel' as const } : {})
    })
  } catch (error) {
    return pairingSaveFailure(error, 'hostSaveFailed')
  }
  // Save a token only this computer holds; the link stops working once it is used.
  const environment = await exchangeSavedEnvironmentPairing({
    userDataPath,
    saved: outcome.environment,
    offer: link.pairing,
    hostCapabilities: runtimeStatus.capabilities,
    ...(isRuntimeRelayEndpoint(link.pairing.endpoint)
      ? { send: sendRemoteRuntimeRequestOnRelay }
      : {})
  })
  return {
    ok: true,
    environment: redactRuntimeEnvironment(environment),
    runtimeStatus,
    ...(outcome.updatedExisting ? { updatedExisting: true as const } : {})
  }
}

/** Replace pairing only after verifying the saved host key; invalid or foreign links leave it untouched. */
export async function verifyAndRepairRuntimeEnvironmentFromPairingCode(
  userDataPath: string,
  args: { selector: string; pairingCode: string }
): Promise<VerifyAndAddRuntimeEnvironmentResult> {
  const existing = await resolveEnvironment(userDataPath, args.selector)
  if (isEphemeralVmRuntimeEnvironment(existing)) {
    return pairingSaveFailure(null, 'repairCloudWorkspace')
  }
  const pairingCode = withTestRelayReach(args.pairingCode)
  // SSH tunnel pairings legitimately use loopback links.
  const verified = await verifyPairingCode(
    pairingCode,
    existing.connectionDependency === 'ssh-tunnel'
  )
  if (!verified.ok) {
    return verified
  }
  // Host key persists across restarts; runtimeId does not.
  if (verified.link.pairing.publicKeyB64 !== getPreferredPairingOffer(existing).publicKeyB64) {
    return {
      ok: false,
      kind: 'different-server',
      message: 'This pairing link is for a different server.'
    }
  }
  let saved: Awaited<ReturnType<typeof updateEnvironmentFromPairingCode>>
  try {
    saved = await updateEnvironmentFromPairingCode(userDataPath, existing.id, {
      pairingCode,
      // The verified same host may have restarted with a new runtimeId.
      runtimeId: verified.runtimeStatus.runtimeId,
      hostPlatform: verified.runtimeStatus.hostPlatform
    })
  } catch (error) {
    return pairingSaveFailure(error, 'repairSaveFailed')
  }
  const environment = await exchangeSavedEnvironmentPairing({
    userDataPath,
    saved,
    offer: verified.link.pairing,
    hostCapabilities: verified.runtimeStatus.capabilities,
    ...(isRuntimeRelayEndpoint(verified.link.pairing.endpoint)
      ? { send: sendRemoteRuntimeRequestOnRelay }
      : {})
  })
  return {
    ok: true,
    environment: redactRuntimeEnvironment(environment),
    runtimeStatus: verified.runtimeStatus
  }
}

/** A store refusal keeps its own message and code; anything else gets the generic save failure. */
function pairingSaveFailure(
  error: unknown,
  fallback: RemoteServerPairingFailureCode
): RemotePairingFailure {
  if (error instanceof RuntimeEnvironmentStoreError && error.code === 'invalid_argument') {
    return {
      ok: false,
      kind: 'environment-save-failed',
      message: error.message,
      ...error.pairingFailure
    }
  }
  return {
    ok: false,
    kind: 'environment-save-failed',
    message: remoteServerPairingFailureText(fallback),
    errorCode: fallback
  }
}

function classifyPairingVerificationError(error: unknown, endpoint: string): RemotePairingFailure {
  if (error instanceof RemoteRuntimeClientError) {
    if (error.code === 'invalid_argument') {
      return invalidAccessLinkResult()
    }
    if (error.code === 'unauthorized' || error.pairingStage === 'access-grant') {
      return {
        ok: false,
        kind: 'access-link-invalid',
        message: 'This access link is no longer valid. Generate a new link on the other host.'
      }
    }
    if (error.pairingStage === 'host-identity') {
      return {
        ok: false,
        kind: 'host-identity-mismatch',
        message: `Orca reached ${endpoint}, but that host does not match this access link.`
      }
    }
    if (error.pairingStage === 'runtime') {
      return {
        ok: false,
        kind: 'connection-interrupted',
        message: `The connection to ${endpoint} was interrupted during verification.`
      }
    }
    if (error.pairingStage === 'connect') {
      return unreachableHostResult(endpoint)
    }
  }
  if (error instanceof Error) {
    return error.message.startsWith('Invalid public key')
      ? invalidAccessLinkResult()
      : { ok: false, kind: 'connection-interrupted', message: error.message }
  }
  return unreachableHostResult(endpoint)
}

function invalidAccessLinkResult(): RemotePairingFailure {
  return {
    ok: false,
    kind: 'access-link-invalid',
    message: 'This access link contains invalid connection details.'
  }
}

function unreachableHostResult(endpoint: string): RemotePairingFailure {
  return {
    ok: false,
    kind: 'host-unreachable',
    message: `Cannot reach Orca at ${endpoint}. Confirm the other host is running and reachable.`
  }
}
