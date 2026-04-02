import { readFileSync } from "fs";
import type { Address } from "viem";

export interface TokenDeployment {
  token: Address;
  vault: Address;
  feed: Address;
  price: number;
  ltv: number;
  liquidationLtv: number;
}

export interface Deployments {
  evc: Address;
  usdcToken: Address;
  usdcVault: Address;
  tokens: Record<string, TokenDeployment>;
  oracle: Address;
  operator: Address;
  executor: Address;
}

const path = process.env.DEPLOYMENTS_PATH ?? "./deployments.json";
export const deployments: Deployments = JSON.parse(
  readFileSync(path, "utf-8"),
);
