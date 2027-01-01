import { encodePairingOffer, parsePairingCode } from '#shared/remote-runtime/pairing/pairing'
import { runtimeRelayPairingTestSwitchOn } from '#shared/remote-runtime/pairing/runtime-relay-endpoint'
import {
  mobileRelayMintFailureFromUnknown,
  type MobileRelayMintFailure
} from '#shared/remote-runtime/relay/mobile-relay-mint-failure'
import type { RelayDeviceBinding } from '../../../mobile-cloud-relay/pairing/relay-revoke-outbox'
import type {
  MobileRelayPairingProvider,
  PairingOfferUnavailable
} from '../runtime-rpc-pairing-types'

type RelayInviteHost = {
  provider: () => Promise<MobileRelayPairingProvider | null>
  bind: (deviceId: string, binding: RelayDeviceBinding) => Promise<boolean>
  retain: (deviceId: string, binding: RelayDeviceBinding) => void
}

function relayMintUnavailable(relayFailure: MobileRelayMintFailure): PairingOfferUnavailable {
  return {
    available: false,
    reason: 'relay_mint_failed',
    guidance:
      'Orca Relay could not create a pairing invite. Check this host’s Relay connection, then retry.',
    relayFailure
  }
}

/** Adds a Relay invite to a paired-desktop offer and binds the device to it. */
export async function withRelayInvite<T extends { pairingUrl: string; deviceId: string }>(
  offer: T,
  host: RelayInviteHost
): Promise<T | PairingOfferUnavailable> {
  const provider = await host.provider()
  if (!provider) {
    return relayMintUnavailable({
      code: 'relay_provider_unavailable',
      stage: 'provider_missing',
      message: 'Orca Relay is not available on this host'
    })
  }
  const direct = parsePairingCode(offer.pairingUrl)
  if (!direct) {
    return relayMintUnavailable({
      code: 'relay_mint_failed',
      stage: 'create_pairing_relay',
      message: 'Pairing offer could not be encoded with Relay'
    })
  }
  let minted: Awaited<ReturnType<MobileRelayPairingProvider['createPairingRelay']>>
  try {
    minted = await provider.createPairingRelay(offer.deviceId)
  } catch (error) {
    const relayFailure = mobileRelayMintFailureFromUnknown({
      stage: 'create_pairing_relay',
      error,
      fallbackCode: 'relay_mint_failed',
      fallbackMessage: 'Relay pairing invite request failed'
    })
    console.warn(`[runtime] Failed to create Relay pairing invite: ${relayFailure.code}`)
    return relayMintUnavailable(relayFailure)
  }
  const { relay, binding, now } = minted
  let bound = false
  try {
    bound = await host.bind(offer.deviceId, binding)
  } catch (error) {
    console.warn('[runtime] Failed to persist Relay pairing binding:', error)
  }
  if (!bound) {
    host.retain(offer.deviceId, binding)
    return relayMintUnavailable({
      code: 'relay_binding_failed',
      stage: 'binding_failed',
      message: 'Could not store Relay binding for the pairing device'
    })
  }
  // Relay offers refuse the runtime scope until desktops pair over Relay; scopeless pairs one.
  const { scope: _scope, ...rest } = direct
  return { ...offer, pairingUrl: encodePairingOffer({ ...rest, relay }, now) }
}

/** Dev builds keep normal desktop pairing links direct unless the switch opts in. */
export async function withTestRelayInvite<T extends { pairingUrl: string; deviceId: string }>(
  offer: T,
  host: RelayInviteHost
): Promise<T | PairingOfferUnavailable> {
  if (!runtimeRelayPairingTestSwitchOn()) {
    return offer
  }
  return withRelayInvite(offer, host)
}
