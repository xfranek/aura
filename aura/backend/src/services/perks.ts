import { PERKS } from "../config/perks";

export type TokenBalances = Record<string, number>;

export interface PerkStatus {
  token: string;
  name: string;
  currentBalance: number;
  threshold: number;
  progress: number; // 0..1 (capped at 1)
  unlocked: boolean;
  newlyUnlocked: boolean;
  benefits: string[];
}

export function checkPerks(
  balances: TokenBalances,
  previouslyUnlocked: Set<string>,
): PerkStatus[] {
  return PERKS.map((perk) => {
    const currentBalance = balances[perk.token] ?? 0;
    const unlocked = currentBalance >= perk.threshold;
    const newlyUnlocked = unlocked && !previouslyUnlocked.has(perk.token);

    return {
      token: perk.token,
      name: perk.name,
      currentBalance,
      threshold: perk.threshold,
      progress: Math.min(1, currentBalance / perk.threshold),
      unlocked,
      newlyUnlocked,
      benefits: perk.benefits,
    };
  });
}
