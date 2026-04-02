export function serializePerk(perk: { minBalance: bigint } & Record<string, unknown>) {
  return {
    ...perk,
    minBalance: perk.minBalance.toString(),
    activationMode: perk.activationMode ?? "auto",
    sourceConfig: {
      tokenAddress: perk.tokenAddress,
      vaultAddress: perk.vaultAddress ?? null,
      balanceMethod: perk.balanceMethod ?? "balanceOf",
    },
  };
}

export function serializeClaim(
  claim: {
    balanceAtClaim: bigint;
    balanceAtRevocation: bigint | null;
    perk?: ({ minBalance: bigint } & Record<string, unknown>) | undefined;
  } & Record<string, unknown>
) {
  return {
    ...claim,
    balanceAtClaim: claim.balanceAtClaim.toString(),
    balanceAtRevocation: claim.balanceAtRevocation?.toString() ?? null,
    perk: claim.perk ? serializePerk(claim.perk) : claim.perk,
  };
}

export function serializeEligiblePerk(
  eligible: {
    perk: { minBalance: bigint } & Record<string, unknown>;
    currentBalance: string | number;
  } & Record<string, unknown>
) {
  return {
    ...eligible,
    perk: serializePerk(eligible.perk),
    currentBalance: String(eligible.currentBalance),
  };
}

export function serializeProgressPerk(
  progress: {
    perk: { minBalance: bigint } & Record<string, unknown>;
    currentBalance: string | number;
    requiredBalance: string | number;
  } & Record<string, unknown>
) {
  return {
    ...progress,
    perk: serializePerk(progress.perk),
    currentBalance: String(progress.currentBalance),
    requiredBalance: String(progress.requiredBalance),
  };
}
