# xPerx Code Audit — Verified Issues

Issues verified against the actual codebase. False positives excluded.

---

## P0 — Will Break on Demo

### 1. Database Precision Loss (real for token balances)

**File**: `packages/backend/src/db/schema.ts`
**Status**: FIXED

`minBalance`, `balanceAtClaim`, `balanceAtRevocation`, `lastBalanceCheck` now use a custom `bigintNumeric` type backed by Postgres `numeric`, storing raw wei values as `bigint` in TypeScript. This replaces the previous `real` (32-bit float) which silently truncated balances beyond ~7 significant digits.

**Fix applied**: Custom Drizzle type `bigintNumeric` → `numeric` column, with `bigint` ↔ `string` conversion.

---

### 2. Bcrypt DoS in Partner Auth

**File**: `packages/backend/src/services/auth/partner-auth.service.ts`
**Status**: REAL

```typescript
const activePartners = await this.db.query.partners.findMany({
  where: eq(partners.isActive, true),
});
for (const partner of activePartners) {
  const matches = await verifySecret(apiKey, partner.secretKeyHash);
```

Iterates ALL active partners, running bcrypt.compare (~100ms each) sequentially. With 50 partners, one invalid key takes 5 seconds. An attacker spamming invalid keys freezes the event loop.

**Impact**: Full API denial of service with trivial effort.

**Fix**: Split API keys into `keyId.secret` format. Lookup partner by `keyId` in O(1), then run exactly one bcrypt check.

---

### 3. No Block Cursor Persistence in Watcher

**File**: `packages/backend/src/services/watcher/transfer-watcher.service.ts`
**Status**: REAL

```typescript
const unwatch = this.adapter.watchTransfers(tokenAddress, async (event) => { ... });
```

Uses viem `watchContractEvent` — an ephemeral WebSocket subscription. If the backend restarts, crashes, or the RPC connection drops, it resubscribes from the current block. All transfers during downtime are permanently missed.

**Impact**: Users who sell tokens during any backend downtime keep their perks forever. The core "auto-invalidation" guarantee is broken.

**Fix**: Persist last processed block to Redis. On startup, query historical logs from `lastBlock` to `currentBlock` before starting live subscription.

---

### 4. Webhook Retry Overlap

**File**: `packages/backend/src/index.ts`
**Status**: REAL

```typescript
const webhookRetryInterval = setInterval(
  () => webhookService.processRetries().catch(console.error),
  30_000
);
```

If `processRetries()` takes longer than 30 seconds (e.g., partner endpoint hangs), the next interval fires while the previous is still running. Both fetch the same pending webhooks, causing duplicate deliveries.

**Impact**: Partners receive duplicate webhook events. State corruption if partner doesn't enforce idempotency.

**Fix**: Replace `setInterval` with recursive `setTimeout` that only schedules the next run after the current one completes.

---

### 5. Webhook Retry Unbounded Query

**File**: `packages/backend/src/services/webhook/webhook.service.ts`
**Status**: REAL

```typescript
const pendingRetries = await this.db.query.webhookLogs.findMany({
  where: and(eq(webhookLogs.status, "retrying"), lte(webhookLogs.nextRetryAt, new Date()))
});
```

No `limit`. If a partner endpoint goes down for hours, thousands of retries queue up and get loaded into memory at once.

**Impact**: OOM crash under sustained partner downtime.

**Fix**: Add `limit: 50` to the query.

---

## P1 — Inconsistency / Logic Flaws

### 6. Anti-Gaming Bypass via Dust Pre-funding

**File**: `packages/backend/src/services/watcher/invalidation.service.ts`
**Status**: REAL

```typescript
if (prevBalance <= 0) {
  // RESET firstSeenAt
} else {
  // keep firstSeenAt unchanged
}
```

Attacker sends 1 wei of TSLAx to 10 wallets. `firstSeenAt` starts ticking. 30 days later, sends the full balance to Wallet A (prevBalance > 0, so firstSeenAt is NOT reset). Claims perk. Transfers to Wallet B (also pre-funded 30 days ago). Claims again. The holding period is meaningless.

**Impact**: Pass-the-token gaming works with minimal preparation cost.

**Fix**: Reset `firstSeenAt` when balance crosses from below `minBalance` to above it, not just from 0. Track against the perk's minimum threshold, not zero.

---

### 7. On-Chain/Off-Chain Desync on Failed Revocation

**File**: `packages/backend/src/services/watcher/invalidation.service.ts`
**Status**: REAL (mitigated by try/catch but still desyncs)

The current code catches the EAS revoke failure but still proceeds to update DB status to REVOKED and send the webhook. The DB and partner think the perk is revoked, but the on-chain attestation remains active.

```typescript
} catch (err) {
  console.error(`[INVALIDATION] Failed to revoke attestation: ${err}`);
}
// DB update and webhook happen OUTSIDE the try block
```

**Impact**: Partner deactivates subscription, but on-chain verification says perk is still valid. Inconsistent state.

**Fix**: Move DB update and webhook dispatch inside the try block, after successful on-chain revocation.

---

### 8. Gas Drain via Automated Reactivation

**File**: `packages/backend/src/services/watcher/invalidation.service.ts`
**Status**: REAL

`checkForReactivation()` automatically calls `easService.createAttestation()` — paying gas from the backend wallet. An attacker can bounce tokens between two eligible wallets to trigger endless attestation creation.

**Impact**: Backend gas wallet drained.

**Fix**: Mark claims as `PENDING_REACTIVATION` only. Require user to re-claim through the API (where rate limiting and holding period checks apply).

---

### 9. Solidity Contracts Use balanceOf, Not sharesOf

**Files**: `packages/blockchain/src/XPerxResolver.sol`, `packages/blockchain/src/XPerxVerifier.sol`
**Status**: RESOLVED

Both on-chain contracts and all backend services now consistently use `balanceOf()` for threshold comparisons. The backend previously used `sharesOf()` (internal rebasing shares), which could diverge from `balanceOf()` (real token value) due to fee decay. The fix aligned the backend to use `balanceOf()`, matching the on-chain contracts, since perks are based on real stock value.

Users should hold a buffer above the minimum threshold to account for fee decay (e.g., 105 TSLAx for a 100 TSLAx requirement).

---

## P2 — Robustness

### 10. Redis OOM via Nonce Spam

**File**: `packages/backend/src/services/auth/siwe.service.ts`
**Status**: REAL but low severity

`/v1/auth/nonce` has no rate limiting. Each call creates a Redis key with 5-minute TTL. Attacker can flood millions of keys.

**Impact**: Redis OOM under sustained attack.

**Fix**: Rate limit the nonce endpoint by IP (e.g., 10 requests per minute).

---

### 11. SDK HTTP Error Handling

**File**: `packages/xperx-partner-sdk/src/client.ts`
**Status**: REAL but low severity

If `response.json()` fails (e.g., Cloudflare 502 returns HTML), the error is an opaque `SyntaxError`.

**Impact**: Poor partner developer experience on infrastructure errors.

**Fix**: Check `content-type` header before calling `.json()`.

---

## FALSE POSITIVES (Not Real Issues)

### Flashloan Attestation Spoofing
**Verdict**: REAL attack vector but IMPRACTICAL. Documented in `docs/security.md`. Live balance verification catches it at every layer. See `test/FlashloanAttack.t.sol` for proof.

### CSRF on Partner Demo
**Verdict**: FALSE POSITIVE. The partner demo runs on `localhost:4000` for development only. No production deployment. No session cookies — uses in-memory state. CSRF requires cookie-based auth.

### SQLite WAL Mode in Partner Demo
**Verdict**: FALSE POSITIVE for hackathon. The demo is single-user, single-process. WAL would help under load but the demo never sees concurrent writes.

### Header Flattening in Partner Demo
**Verdict**: FALSE POSITIVE. The webhook signature headers (`X-XPerx-Signature`, `X-XPerx-Timestamp`) are single-value. No proxy duplicates these specific custom headers. `Object.fromEntries` works correctly.

### Webhook Replay Attack
**Verdict**: FALSE POSITIVE. The SDK's `reducePerkEntitlement()` already checks `lastEventId` and `updatedAt` timestamps. Events are deduplicated. The 300-second window is standard practice (matches Stripe's webhook tolerance).

### Admin Key Centralization
**Verdict**: REAL but accepted for hackathon. Single admin key for `addSupportedToken()`. Fix path: `Ownable2Step`. Not a runtime bug.
