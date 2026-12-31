# Self-hosted Relay (no Orca Cloud sign-in)

This fork can talk to a self-hosted `cloud/apps/relay` without an Orca Cloud account. The desktop
signs its own host-control JWT with a local ES256 key; the official relay validates it against a
static JWKS. Mobile pairing, invite/resume credentials, E2EE and frame forwarding are unchanged.

Enabled only when `ORCA_RELAY_HOST_KEY` is set (and the device is not under managed policy).
Cloud features (accounts, shared hosts, connectors) remain unavailable.

## 1. Generate the host key and JWKS

```sh
node config/scripts/relay-self-host/generate-host-key.mjs ./orca-relay-self-host
```

This writes `relay-host-key.pem` (keep private, desktop only) and `jwks.json` (public, serve to relay).

## 2. Run the combined relay

Build from `cloud/`:

```sh
cd cloud
docker build -f apps/relay/Dockerfile -t orca-relay:local .
```

```sh
PORT=8080
ORCA_RELAY_ROLE=combined
ORCA_RELAY_PUBLIC_URL=https://relay.example.com
ORCA_RELAY_CELL_URL=https://relay.example.com
ORCA_RELAY_DATA_DIR=/data
ORCA_RELAY_AUTH_ISSUER=https://relay.example.com
ORCA_RELAY_JWKS_URL=https://relay.example.com/jwks.json
ORCA_RELAY_ASSIGNMENT_SIGNING_KEY=<openssl rand -hex 32>
ORCA_RELAY_ADMIN_AUDIENCE=https://relay.example.com/admin
ORCA_RELAY_DEPLOY_SERVICE_ACCOUNT=admin@example.com
```

Without `DATABASE_URL` the relay uses SQLite at `$ORCA_RELAY_DATA_DIR/orca-relay.sqlite`.
`/ready` checks JWKS reachability, so put the JWKS online first.

Example Caddyfile (serves the JWKS file and proxies WebSocket upgrades):

```caddyfile
relay.example.com {
    handle /jwks.json {
        root * /srv/orca-relay-self-host
        file_server
    }
    reverse_proxy 127.0.0.1:8080
}
```

## 3. Launch the desktop

```sh
ORCA_RELAY_HOST_KEY=/path/to/relay-host-key.pem \
ORCA_RELAY_URL=https://relay.example.com \
ORCA_RELAY_HOST_KEY_ID=orca-relay-host-1 \
<orca>
```

- `ORCA_RELAY_AUTH_ISSUER` defaults to `ORCA_RELAY_URL`; set it explicitly if the relay uses a different issuer.
- `ORCA_RELAY_HOST_KEY` accepts a PEM path or inline PEM.
- Settings → Mobile → Orca Relay should now be enabled without signing in.
