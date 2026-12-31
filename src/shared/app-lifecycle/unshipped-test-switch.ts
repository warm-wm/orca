import { getAppEnvironment, hasAppEnvironment } from './app-environment'

const PACKAGED_RELAY_TEST_SWITCHES = new Set([
  'ORCA_TEST_RUNTIME_RELAY_PAIRING',
  'ORCA_TEST_REMOTE_RUNTIME_ONE_LINK'
])

/** A test-only env switch: honored in tests and unpackaged dev builds, never in a shipped build. */
export function unshippedTestSwitchOn(name: string): boolean {
  if (hasAppEnvironment() && getAppEnvironment().isPackaged()) {
    return false
  }
  return typeof process !== 'undefined' && process.env?.[name] === '1'
}

/** Fork packages ship desktop Relay pairing and its one-link path enabled by default. */
export function packagedRelayTestSwitchOn(name: string): boolean {
  return (
    PACKAGED_RELAY_TEST_SWITCHES.has(name) &&
    hasAppEnvironment() &&
    getAppEnvironment().isPackaged()
  )
}
