# Berkshire Demo

`berkshire-demo` is the reference partner demo for the Aura + xPerx flow.

It uses the same paths as the hackathon demo:

- creates a verification session on the Berkshire server through `@xperx/partner-sdk`
- renders the returned Aura QR code in the frontend
- mocks the Aura app with `@xperx/castar-sdk`
- waits for xPerx to mint the attestation onchain
- verifies the attestation again from the partner side
- applies the signed xPerx webhook payload to unlock or revoke the benefit

## Environment

Copy `packages/berkshire-demo/.env.example` and fill in:

```bash
VITE_XPERX_BASE_URL=http://localhost:3000/v1
VITE_XPERX_PUBLISHABLE_KEY=pk_live_replace_me
VITE_XPERX_PERK_ID=
VITE_XPERX_METADATA=berkshire-demo
```

## Run The Demo

From the repo root:

```bash
bun install
bun run --cwd packages/backend dev
bun run --cwd packages/berkshire-demo dev
```

Open the Berkshire page, connect the partner, generate the QR code, and scan it with Aura.

## End-To-End Verification Checklist

### 1. Session creation

- Load the Berkshire page
- Click `Connect Partner`
- Click `Generate QR`
- Confirm a real Aura QR code appears
- Confirm the session state is `pending`

### 2. Aura scan and attestation success

- Scan the QR code in Aura, or click `Mock Aura Scan`
- Confirm the session settles successfully
- Confirm the proof section shows:
  - `attestation uid`
  - `claim transaction`
  - `partner verification`
  - `verification status`
  - `balance proof`

### 3. Partner webhook proof delivery

- Inspect the partner webhook receiver / demo inbox
- Confirm the signed `perk.activated` webhook arrives
- Confirm webhook payload includes:
  - `claim.attestationUid`
  - `transaction.claimTxHash`
  - `verificationSession.sessionId`
  - `verificationSession.metadata`

### 4. Revocation path

- Transfer the qualifying tokens away from the verified wallet
- Wait for the existing watcher path to process the transfer
- Confirm the partner receives `perk.revoked`
- Confirm the frontend can no longer produce a successful verification for that user until holdings recover

### 5. Reactivation path

- Restore the qualifying balance
- Wait for the current backend reactivation logic
- Confirm the partner receives `perk.reactivated`
- Confirm verification succeeds again once the backend marks the user eligible

## Verification Commands

```bash
bun run --cwd packages/xperx-partner-sdk test
bun test packages/castar-sdk
bun run --cwd packages/berkshire-demo test
bun run --cwd packages/berkshire-demo build
```
