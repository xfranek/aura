import {
  createPublicClient,
  createWalletClient,
  http,
  parseAbi,
  encodeFunctionData,
  formatUnits,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import { privateKeyToAccount, nonceManager } from "viem/accounts";
import { erc7821Actions } from "viem/experimental";
import { deployments } from "../config/deployments";

type ContractCall = {
  address: Address;
  abi: any;
  functionName: string;
  args: any[];
};

// Ink testnet chain definition
const inkTestnet = {
  id: Number(process.env.CHAIN_ID ?? 763373),
  name: "Ink Sepolia",
  nativeCurrency: { name: "ETH", symbol: "ETH", decimals: 18 },
  rpcUrls: {
    default: { http: [process.env.INK_RPC_URL!] },
  },
} as const;

export const publicClient = createPublicClient({
  chain: inkTestnet,
  transport: http(process.env.INK_RPC_URL),
});

// @ts-ignore — lazy init to avoid crash when OPERATOR_PRIVATE_KEY is placeholder
let _operatorClient: any = null;

function getOperatorClient() {
  if (!_operatorClient) {
    const operatorAccount = privateKeyToAccount(
      process.env.OPERATOR_PRIVATE_KEY as Hex,
      { nonceManager },
    );
    _operatorClient = createWalletClient({
      account: operatorAccount,
      chain: inkTestnet,
      transport: http(process.env.INK_RPC_URL),
    });
  }
  return _operatorClient;
}


// --- ABIs ---

const vaultAbi = parseAbi([
  "function deposit(uint256 assets, address receiver) returns (uint256 shares)",
  "function borrow(uint256 assets, address receiver) returns (uint256 shares)",
  "function repay(uint256 assets, address receiver) returns (uint256 shares)",
  "function balanceOf(address account) view returns (uint256)",
  "function convertToAssets(uint256 shares) view returns (uint256)",
  "function maxWithdraw(address owner) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function debtOf(address account) view returns (uint256)",
]);

const erc20Abi = parseAbi([
  "function mint(address to, uint256 amount)",
  "function approve(address spender, uint256 amount) returns (bool)",
  "function transfer(address to, uint256 amount) returns (bool)",
  "function balanceOf(address account) view returns (uint256)",
  "function decimals() view returns (uint8)",
]);

const evcAbi = parseAbi([
  "function enableCollateral(address account, address vault)",
  "function enableController(address account, address vault)",
]);

const oracleAbi = parseAbi([
  "function getQuote(uint256 amount, address base, address quote) view returns (uint256)",
]);

// --- EIP-7702 gas sponsorship via ERC-7821 executor ---
// User delegates their EOA code to the executor contract (via 7702 auth).
// Operator sends tx to user's address → executor makes subcalls → msg.sender in
// target contracts = user's address. Operator pays gas.

async function sendAsUser(
  userPrivateKey: Hex,
  ...contractCalls: ContractCall[]
): Promise<Hex> {
  const userAccount = privateKeyToAccount(userPrivateKey);
  const operator = getOperatorClient().extend(erc7821Actions());

  const userClient = createWalletClient({
    account: userAccount,
    chain: inkTestnet,
    transport: http(process.env.INK_RPC_URL),
  });

  // User signs 7702 authorization delegating their EOA to the executor
  const authorization = await userClient.signAuthorization({
    contractAddress: deployments.executor,
  });

  // Operator sends tx to user's address; executor batches all calls
  const calls = contractCalls.map((c) => ({
    to: c.address,
    data: encodeFunctionData({ abi: c.abi, functionName: c.functionName, args: c.args }),
  }));

  const hash = await operator.execute({
    address: userAccount.address,
    authorizationList: [authorization],
    calls,
  });

  return hash;
}

// --- Read functions ---

/** Get token balance in an Euler vault (shares → assets) */
export async function getVaultBalance(
  vaultAddress: Address,
  account: Address,
): Promise<bigint> {
  const shares = await publicClient.readContract({
    address: vaultAddress,
    abi: vaultAbi,
    functionName: "balanceOf",
    args: [account],
  });
  if (shares === 0n) return 0n;
  return publicClient.readContract({
    address: vaultAddress,
    abi: vaultAbi,
    functionName: "convertToAssets",
    args: [shares],
  });
}

/** Get raw ERC20 token balance (not in vault) */
export async function getTokenBalance(
  tokenAddress: Address,
  account: Address,
): Promise<bigint> {
  return publicClient.readContract({
    address: tokenAddress,
    abi: erc20Abi,
    functionName: "balanceOf",
    args: [account],
  });
}

/** Get price quote from oracle: how much `quote` for `amount` of `base` */
export async function getPrice(
  baseToken: Address,
  quoteToken: Address,
  amount: bigint = parseUnits("1", 18),
): Promise<bigint> {
  try {
    return await publicClient.readContract({
      address: deployments.oracle,
      abi: oracleAbi,
      functionName: "getQuote",
      args: [amount, baseToken, quoteToken],
    });
  } catch (e) {
    console.warn(`[euler] oracle getQuote reverted for base=${baseToken} quote=${quoteToken}`, (e as Error).message);
    return 0n;
  }
}

/** Get all positions for a user across all token vaults.
 *  Runs sequentially to avoid RPC rate limits. */
export async function getPositions(userAddress: Address) {
  const entries = Object.entries(deployments.tokens);
  const positions = [];
  for (const [symbol, dep] of entries) {
    const balance = await getVaultBalance(dep.vault, userAddress);
    const walletRaw = await getTokenBalance(dep.token, userAddress);
    const priceRaw = await getPrice(dep.token, deployments.usdcToken);
    const priceUsd = Number(formatUnits(priceRaw, 6));
    const balanceNum = Number(formatUnits(balance, 18));
    const walletNum = Number(formatUnits(walletRaw, 18));
    positions.push({
      token: symbol,
      symbol,
      balance: balanceNum,
      walletBalance: walletNum,
      priceUSD: priceUsd,
      valueUSD: (balanceNum + walletNum) * priceUsd,
      vaultValueUSD: balanceNum * priceUsd,
      walletValueUSD: walletNum * priceUsd,
      ltv: dep.ltv / 10000,
      vaultAddress: dep.vault,
      tokenAddress: dep.token,
    });
  }
  return positions;
}

export async function getHoldingSnapshot(userAddress: Address) {
  return Promise.all(
    Object.entries(deployments.tokens).map(async ([symbol, dep]) => {
      const [vaultBalance, walletBalance] = await Promise.all([
        getVaultBalance(dep.vault, userAddress),
        getTokenBalance(dep.token, userAddress),
      ]);

      return {
        symbol,
        tokenAddress: dep.token,
        vaultAddress: dep.vault,
        walletBalance,
        vaultBalance,
        effectiveBalance: walletBalance + vaultBalance,
      };
    })
  );
}

/** Get total collateral value and debt for a user */
export async function getAccountState(userAddress: Address) {
  const positions = await getPositions(userAddress);
  const totalValueUSD = positions.reduce((s, p) => s + p.valueUSD, 0);
  const totalCollateralValueUSD = positions.reduce((s, p) => s + p.vaultValueUSD, 0);

  // Debt = USDC owed via debtOf (not balanceOf which is deposit shares)
  let totalDebtUSD = 0;
  try {
    const debtRaw = await publicClient.readContract({
      address: deployments.usdcVault,
      abi: vaultAbi,
      functionName: "debtOf",
      args: [userAddress],
    });
    totalDebtUSD = Number(formatUnits(debtRaw, 6));
  } catch (e) {
    console.warn(`[euler] debtOf failed:`, (e as Error).message);
  }

  // Available borrow = sum(vault_collateral * ltv) - debt
  const maxBorrow = positions.reduce((s, p) => s + p.vaultValueUSD * p.ltv, 0);
  const availableBorrowUSD = Math.max(0, maxBorrow - totalDebtUSD);

  return {
    positions,
    totalValueUSD,
    totalCollateralValueUSD,
    totalDebtUSD,
    netBalanceUSD: totalValueUSD - totalDebtUSD,
    availableBorrowUSD,
  };
}

// --- Write functions (EIP-7702: operator sponsors gas) ---

/** Borrow USDC from Euler against user's collateral */
export async function borrowUSDC(
  userPrivateKey: Hex,
  amountUsd: number,
): Promise<Hex> {
  const userAddress = privateKeyToAccount(userPrivateKey).address;
  const amount = parseUnits(amountUsd.toFixed(6), 6);

  const hash = await sendAsUser(userPrivateKey, {
    address: deployments.usdcVault,
    abi: vaultAbi,
    functionName: "borrow",
    args: [amount, userAddress],
  });

  console.log(`[euler] borrow ${amountUsd} USDC tx=${hash}`);
  return hash;
}

/** Transfer token from user's wallet (uses 7702 gas sponsorship) */
export async function transferFromUser(
  userPrivateKey: Hex,
  tokenAddress: Address,
  to: Address,
  amount: bigint,
): Promise<Hex> {
  const hash = await sendAsUser(userPrivateKey, {
    address: tokenAddress,
    abi: erc20Abi,
    functionName: "transfer",
    args: [to, amount],
  });
  console.log(`[euler] transfer token=${tokenAddress} to=${to} amount=${amount} tx=${hash}`);
  return hash;
}

/** Mint mock stock token (operator calls mint on the mock ERC20) */
export async function mintToken(
  tokenAddress: Address,
  to: Address,
  amount: bigint,
): Promise<Hex> {
  const hash = await getOperatorClient().writeContract({
    address: tokenAddress,
    abi: erc20Abi,
    functionName: "mint",
    args: [to, amount],
  });

  console.log(`[euler] mint token=${tokenAddress} to=${to} amount=${amount} tx=${hash}`);
  return hash;
}

/** Approve vault to spend token, then deposit into Euler vault (batched in 1 tx) */
export async function depositToVault(
  userPrivateKey: Hex,
  tokenAddress: Address,
  vaultAddress: Address,
  amount: bigint,
): Promise<Hex> {
  const userAddress = privateKeyToAccount(userPrivateKey).address;

  // Approve + deposit batched in a single 7702 tx via ERC-7821 executor
  const hash = await sendAsUser(
    userPrivateKey,
    {
      address: tokenAddress,
      abi: erc20Abi,
      functionName: "approve",
      args: [vaultAddress, amount],
    },
    {
      address: vaultAddress,
      abi: vaultAbi,
      functionName: "deposit",
      args: [amount, userAddress],
    },
  );

  console.log(`[euler] deposit vault=${vaultAddress} amount=${amount} tx=${hash}`);
  return hash;
}

/** Enable a vault as collateral for a user (via EVC) */
export async function enableCollateral(
  userPrivateKey: Hex,
  vaultAddress: Address,
): Promise<Hex> {
  const userAddress = privateKeyToAccount(userPrivateKey).address;
  return sendAsUser(userPrivateKey, {
    address: deployments.evc,
    abi: evcAbi,
    functionName: "enableCollateral",
    args: [userAddress, vaultAddress],
  });
}

/** Enable USDC vault as controller (borrow source) for a user */
export async function enableController(
  userPrivateKey: Hex,
): Promise<Hex> {
  const userAddress = privateKeyToAccount(userPrivateKey).address;
  return sendAsUser(userPrivateKey, {
    address: deployments.evc,
    abi: evcAbi,
    functionName: "enableController",
    args: [userAddress, deployments.usdcVault],
  });
}

// --- Feed maintenance ---

const feedAbi = parseAbi([
  "function setAnswer(int256 answer)",
]);

/** Fetch live mid-price from Backed.fi for a stock symbol.
 *  Returns price in Chainlink 8-decimal format, or null on failure. */
async function fetchBackedPrice(symbol: string): Promise<bigint | null> {
  try {
    const res = await fetch(
      `https://api.backed.fi/api/v1/quotes/assets/${symbol}x`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { bid: number; ask: number };
    const mid = (data.bid + data.ask) / 2 / 100; // cents → dollars
    // Chainlink 8 decimals: $135.50 → 13550000000
    return BigInt(Math.round(mid * 1e8));
  } catch {
    return null;
  }
}

/** Fetch live prices from Backed.fi and push them to the MockChainlinkFeeds.
 *  Falls back to static deployment prices if the API is unreachable.
 *  Sends txns sequentially with delay to avoid RPC rate limits. */
export async function refreshFeeds(): Promise<void> {
  const operator = getOperatorClient();
  const entries = Object.entries(deployments.tokens);

  // Fetch all live prices in parallel (these are HTTP to backed.fi, not RPC)
  const livePrices = await Promise.all(
    entries.map(([symbol]) => fetchBackedPrice(symbol)),
  );

  for (let i = 0; i < entries.length; i++) {
    const [symbol, dep] = entries[i];
    const price = livePrices[i] ?? BigInt(dep.price);
    const source = livePrices[i] ? "backed.fi" : "static";
    try {
      const hash = await operator.writeContract({
        address: dep.feed,
        abi: feedAbi,
        functionName: "setAnswer",
        args: [price],
      });
      console.log(`[feeds] ${symbol} → $${Number(price) / 1e8} (${source}) tx=${hash}`);
    } catch (e) {
      console.error(`[feeds] failed ${symbol}:`, (e as Error).shortMessage || (e as Error).message);
    }
    // Delay between txns to stay under rate limit
    if (i < entries.length - 1) await new Promise((r) => setTimeout(r, 1500));
  }
}
