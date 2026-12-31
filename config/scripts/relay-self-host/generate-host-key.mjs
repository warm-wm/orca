#!/usr/bin/env node
import { generateKeyPairSync } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const outDir = resolve(process.argv[2] ?? './orca-relay-self-host')
const keyId = process.argv[3] ?? 'orca-relay-host-1'

mkdirSync(outDir, { recursive: true })
const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
const privatePem = privateKey.export({ type: 'pkcs8', format: 'pem' })
const jwk = publicKey.export({ format: 'jwk' })
const jwks = {
  keys: [
    {
      kty: jwk.kty,
      crv: jwk.crv,
      x: jwk.x,
      y: jwk.y,
      kid: keyId,
      alg: 'ES256',
      use: 'sig'
    }
  ]
}

const keyPath = join(outDir, 'relay-host-key.pem')
const jwksPath = join(outDir, 'jwks.json')
writeFileSync(keyPath, privatePem, { mode: 0o600 })
writeFileSync(jwksPath, `${JSON.stringify(jwks, null, 2)}\n`)

console.log(`private key: ${keyPath}`)
console.log(`JWKS:        ${jwksPath}`)
console.log('\nDesktop env:')
console.log(`  ORCA_RELAY_HOST_KEY=${keyPath}`)
console.log('  ORCA_RELAY_URL=https://relay.example.com')
console.log(`  ORCA_RELAY_HOST_KEY_ID=${keyId}`)
console.log('\nServe this at https://relay.example.com/jwks.json and set relay env:')
console.log('  ORCA_RELAY_AUTH_ISSUER=https://relay.example.com')
console.log('  ORCA_RELAY_JWKS_URL=https://relay.example.com/jwks.json')
