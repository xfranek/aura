# xPerx Security Model

## On-Chain Attestation Spoofing (Flashloan Attack)

### The Attack

EAS is a public, permissionless protocol. Anyone can submit an attestation request directly to the EAS contract, bypassing the xPerx backend entirely. An attacker could:

1. Borrow xStock tokens via flashloan
2. Call `EAS.attest()` directly with the xPerx schema
3. The `XPerxResolver` checks `balanceOf(wallet) >= minBalance` — passes
4. Repay the flashloan in the same transaction
5. The attacker holds a valid, unrevoked EAS attestation

Additionally, the attacker can set `minHoldDays = 0` in the attestation data, since the resolver records this value but does not enforce it on-chain.

### Why This Is Impractical

xPerx uses a three-layer defense architecture. The on-chain attestation is only Layer 1 — it is never trusted in isolation.

**Layer 1 — XPerxVerifier (on-chain, live balance check)**

Every call to `verifyPerk()` performs a fresh `balanceOf()` read. After the flashloan is repaid, the attacker's balance is 0. The verifier returns `valid = false, hasBalance = false`. The attestation UID exists but verification fails every time.

Proven in: `test/FlashloanAttack.t.sol::test_flashloan_creates_valid_attestation`

**Layer 2 — Transfer Watcher (off-chain, real-time)**

The watcher monitors Transfer events. If the attacker ever held tokens and transferred them out, the watcher detects the balance drop and triggers revocation. However, since the attacker never had a backend claim record, the watcher has nothing to revoke — the rogue attestation is invisible to the system.

**Layer 3 — Backend API (off-chain, holding period + claim records)**

The Partner Verify API (`GET /v1/verify/:uid`) performs its own live balance check using `balanceOf()`. Even if an attacker presents the attestation UID, the API returns `status: "insufficient_balance"`.

The backend `ClaimService` enforces:
- `walletTokenTracking.firstSeenAt` — minimum holding period (e.g., 7 days)
- Duplicate claim prevention
- Claim records exist only for attestations created through the backend

A rogue attestation has no corresponding claim in the database. No partner webhook is ever sent. No perk is ever activated.

### Attack Surface Summary

| Vector | Outcome |
|---|---|
| Attacker calls verifier directly | `valid = false` (no balance) |
| Attacker presents UID to partner API | `insufficient_balance` (live check) |
| Attacker presents UID to partner SDK | SDK calls verify API, same result |
| Partner checks EAS directly (no xPerx) | Could see unrevoked attestation — mitigated by partner onboarding docs |

The only scenario where this attack succeeds is if a partner bypasses both the xPerx API and the on-chain verifier, and naively checks only whether an attestation UID exists on EAS. This is prevented by partner integration documentation and the SDK.

### Future Hardening (Post-Hackathon)

**Add `trustedAttester` check to the resolver:**

```solidity
address public immutable trustedAttester;

constructor(IEAS eas, address _admin, address _trustedAttester) SchemaResolver(eas) {
    admin = _admin;
    trustedAttester = _trustedAttester;
}

function onAttest(Attestation calldata attestation, uint256) internal override returns (bool) {
    if (attestation.attester != trustedAttester) return false;
    // ... existing checks
}
```

This restricts attestation creation to the xPerx backend wallet only. Flashloan attacks become impossible because the attacker cannot sign as the trusted attester.

**Add admin transfer mechanism:**

Replace the single `admin` address with OpenZeppelin's `Ownable2Step` for safe admin key rotation:

```solidity
import {Ownable2Step, Ownable} from "@openzeppelin/contracts/access/Ownable2Step.sol";
```

This prevents permanent lockout if the admin key is compromised or lost.

## Rebasing Token Considerations

xStock tokens use `BackedAutoFeeTokenImplementation` with a shares/multiplier rebasing model. The `balanceOf()` return value decreases over time due to `feePerPeriod`, even without any transfers.

xPerx uses `balanceOf()` consistently across all layers — on-chain contracts (XPerxResolver, XPerxVerifier) and backend services (claim eligibility, invalidation thresholds, partner verification). This ensures the perk system tracks real stock value, not internal share accounting.

Because fee decay gradually reduces `balanceOf()`, users should purchase slightly more than the minimum required balance to maintain perk eligibility. For example, if a perk requires 100 TSLAx, holding 105 TSLAx provides a buffer against fee decay.
