import type { SessionOptionsCliUpdate } from '../native-chat-session-options'

/** A configured provider model catalog is the whole menu, so Orca's CLI upgrade rows add nothing. */
export function modelMenuCliUpdate(
  cliUpdate: SessionOptionsCliUpdate | undefined,
  usesLocalModelCatalog: boolean | undefined
): SessionOptionsCliUpdate | undefined {
  return usesLocalModelCatalog === true ? undefined : cliUpdate
}
