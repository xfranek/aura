# Cold Start

This is the shortest safe path to bring the local Castar + xPerx backend stack up from scratch.

Use this when:
- xPerx migrations were half-applied
- `db:migrate` failed on existing enum/types
- you want the exact seeded demo perk catalog again
- you want Castar and xPerx reconnected cleanly

## One Command

From the monorepo root:

```bash
./run-all.sh --cold-start
```

This does the following in the correct order:
- stops old local backend/demo processes
- checks local Postgres on `5432`
- verifies Castar schema and initializes it if missing
- fully resets the `xperx` database
- runs xPerx migrations
- runs xPerx seed
- starts xPerx first on `3001`
- verifies xPerx client catalog with the VEST client key
- starts Castar on `3000`
- starts partner demo on `4000`
- starts Berkshire demo on `4100` or `5173`

Mobile is not started by default.

If you also want Expo started:

```bash
./run-all.sh --cold-start --with-mobile
```

If you want the stack to open in a split tmux log view immediately:

```bash
./run-all.sh --cold-start --logs
```

or without DB reset:

```bash
./run-all.sh --logs
```

## Normal Start

If the databases are already in a good state and you only want to restart services:

```bash
./run-all.sh
```

## Expected Order

The correct boot order is:

1. xPerx database preparation
2. xPerx backend
3. Castar backend
4. optional demos
5. mobile app

Do not start Castar before xPerx if you want xPerx sync jobs to succeed immediately.

## Required Env

These values must exist for the current local flow.

In `aura/backend/.env`:
- `DATABASE_URL`
- `DEPLOYMENTS_PATH=./deployments.json`
- `XPERX_BASE_URL=http://127.0.0.1:3001`
- `XPERX_CLIENT_API_KEY=ck_live_dev000000000000000.0000000000000000000000000000000`
- `XPERX_CHAIN_ID=763373`

In `xperx/packages/backend/.env`:
- `DATABASE_URL=postgresql://.../xperx`
- `CHAIN_ID=763373`
- `RPC_URL=https://rpc-gel-sepolia.inkonchain.com`
- `CASTAR_DEPLOYMENTS_PATH=../../../aura/backend/deployments.json`
- `ATTESTATION_SIGNER_PRIVATE_KEY=...`
- `LOCAL_SCHEMA_UID=...`
- `LOCAL_RESOLVER_ADDRESS=0xfaf1e7512Bffb1454EE8E30529E2044e09F0DAA1`
- `LOCAL_VERIFIER_ADDRESS=0x185dd895d5B947b7ab69F6Abe3b603C89Ab88F2B`
- `SEED_VEST_CLIENT_SK=ck_live_dev000000000000000.0000000000000000000000000000000`

## Important Notes

- `run-all.sh --cold-start` resets only the `xperx` database. It does not wipe the Castar `bridge` database.
- xPerx `db:seed` may print `addSupportedToken` revert warnings. In the current setup these warnings are non-fatal if the seed continues and ends with `Seed complete!`
- xPerx backend already starts the embedded watcher unless `DISABLE_EMBEDDED_WATCHER=true`. You usually do not need a second watcher process.
- xPerx uses token and vault addresses from `aura/backend/deployments.json`. If those addresses change, update that file before cold start.

## Health Checks

After startup these should work:

```bash
curl -s http://127.0.0.1:3001/health
curl -s http://127.0.0.1:3000/health
curl -s 'http://127.0.0.1:3001/v1/client/perks/catalog?chain=763373' \
  -H 'Authorization: Bearer ck_live_dev000000000000000.0000000000000000000000000000000'
```

## Logs

`run-all.sh --logs` opens a tmux session named `castar-stack-logs` with split panes for:
- Castar backend
- xPerx backend
- partner demo
- Berkshire demo

Optional extra windows:
- `watcher` if standalone xPerx watcher is enabled
- `mobile` if you used `--with-mobile`

Useful tmux commands:

```bash
tmux attach -t castar-stack-logs
tmux kill-session -t castar-stack-logs
```

Detach from logs without stopping services:

```text
Ctrl-b, then d
```

## If Something Still Breaks

Check logs here:
- `run-all-logs/xperx-backend.log`
- `run-all-logs/aura-backend.log`
- `run-all-logs/partner-demo.log`
- `run-all-logs/berkshire-demo.log`

Most common causes:
- wrong `XPERX_CLIENT_API_KEY` in `aura/backend/.env`
- old `aura/backend/deployments.json`
- Postgres not running on `5432`
- xPerx started manually before a clean cold start and left stale DB state behind
