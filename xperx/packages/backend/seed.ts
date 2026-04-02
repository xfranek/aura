import { db, sql } from "./src/db/client";
import {
  claims,
  clients,
  clientUsers,
  partners,
  perks,
  webhookLogs,
  users,
  wallets,
  walletTokenTracking,
} from "./src/db/schema";
import { SUPPORTED_TOKENS, getTokenBySymbol } from "./src/config/tokens";
import { CHAIN_CONFIG, ChainId } from "./src/config/chains";
import { EASService } from "./src/services/attestation/eas.service";
import { generateApiKey, parseApiKey, hashSecret, generateWebhookSecret } from "./src/utils/crypto";
import crypto from "crypto";

const DECIMALS = 18n;
const toWei = (n: bigint) => n * 10n ** DECIMALS;

async function seed() {
  console.log("Seeding xPerx database...\n");

  // Clear existing seed data (respecting FK order)
  await db.delete(claims);
  await db.delete(clientUsers);
  await db.delete(walletTokenTracking);
  await db.delete(webhookLogs);
  await db.delete(perks);
  await db.delete(clients);
  await db.delete(partners);
  await db.delete(wallets);
  await db.delete(users);

  // Use deterministic dev credentials so partner-demo .env can be pre-filled
  const publishableKey =
    process.env.SEED_PARTNER_PK || generateApiKey("pk_live");
  const secretKey =
    process.env.SEED_PARTNER_SK || generateApiKey("sk_live");
  const { keyId: secretKeyId } = parseApiKey(secretKey)!;
  const secretKeyHash = await hashSecret(secretKey);
  const webhookSecret =
    process.env.SEED_WEBHOOK_SECRET || generateWebhookSecret();

  const berkshirePublishableKey =
    process.env.SEED_BERKSHIRE_PARTNER_PK || generateApiKey("pk_live");
  const berkshireSecretKey =
    process.env.SEED_BERKSHIRE_PARTNER_SK || generateApiKey("sk_live");
  const { keyId: berkshireSecretKeyId } = parseApiKey(berkshireSecretKey)!;
  const berkshireSecretKeyHash = await hashSecret(berkshireSecretKey);
  const berkshireWebhookSecret =
    process.env.SEED_BERKSHIRE_WEBHOOK_SECRET || generateWebhookSecret();

  const vestSecretKey =
    process.env.SEED_VEST_CLIENT_SK || generateApiKey("ck_live");
  const { keyId: vestSecretKeyId } = parseApiKey(vestSecretKey)!;
  const vestSecretKeyHash = await hashSecret(vestSecretKey);

  const [vestClient] = await db
    .insert(clients)
    .values({
      name: "VEST",
      slug: "vest",
      secretKeyId: vestSecretKeyId,
      secretKeyHash: vestSecretKeyHash,
      isActive: true,
    })
    .returning();

  // Insert Netflix partner
  const [partner] = await db
    .insert(partners)
    .values({
      companyName: "Netflix",
      email: "perks@netflix.com",
      websiteUrl: "https://netflix.com",
      publishableKey,
      secretKeyId,
      secretKeyHash,
      webhookUrl: "http://localhost:4000/webhook",
      webhookSecret,
      isActive: true,
    })
    .returning();

  const [berkshirePartner] = await db
    .insert(partners)
    .values({
      companyName: "Berkshire Hathaway",
      email: "shareholder@berkshirehathaway.com",
      websiteUrl: "https://www.berkshirehathaway.com",
      publishableKey: berkshirePublishableKey,
      secretKeyId: berkshireSecretKeyId,
      secretKeyHash: berkshireSecretKeyHash,
      webhookUrl: "http://localhost:4100/webhook",
      webhookSecret: berkshireWebhookSecret,
      isActive: true,
    })
    .returning();

  const appleSecretKey = generateApiKey("sk_live");
  const { keyId: appleSecretKeyId } = parseApiKey(appleSecretKey)!;
  const appleSecretKeyHash = await hashSecret(appleSecretKey);

  const [applePartner] = await db
    .insert(partners)
    .values({
      companyName: "Apple",
      email: "perks@apple.com",
      websiteUrl: "https://www.apple.com",
      publishableKey: generateApiKey("pk_live"),
      secretKeyId: appleSecretKeyId,
      secretKeyHash: appleSecretKeyHash,
      webhookUrl: null,
      webhookSecret: null,
      isActive: true,
    })
    .returning();

  // Insert demo perks
  const xNFLX = getTokenBySymbol("xNFLX", ChainId.INK_SEPOLIA);
  const xBRKB = getTokenBySymbol("xBRK.Bx", ChainId.INK_SEPOLIA);
  const xAPPL = getTokenBySymbol("xAPPL", ChainId.INK_SEPOLIA);

  if (!xNFLX || !xBRKB || !xAPPL) {
    throw new Error(
      "Missing shared xStock config for xNFLX/xBRK.Bx/xAPPL. Check backend/deployments.json or CASTAR_DEPLOYMENTS_PATH."
    );
  }

  const insertedPerks = await db.insert(perks).values([
    {
      partnerId: partner.id,
      tokenAddress: xNFLX.address.toLowerCase(),
      tokenSymbol: "xNFLX",
      chain: ChainId.INK_SEPOLIA,
      minBalance: toWei(10n),
      minHoldDays: 0,
      onChainPerkId: 1,
      name: "Netflix Checkout Cashback",
      description:
        "Hold 10 Netflix stocks to unlock 100% cashback at checkout.",
      benefitType: "cashback",
      benefitValue: "100%",
      perkType: "transactional",
      activationMode: "auto",
      eligibilitySource: xNFLX.vaultAddress ? "wallet_plus_vault" : "wallet",
      vaultAddress: xNFLX.vaultAddress,
      balanceMethod: "sharesOf",
      isActive: true,
    },
    {
      partnerId: berkshirePartner.id,
      tokenAddress: xBRKB.address.toLowerCase(),
      tokenSymbol: "xBRK.Bx",
      chain: ChainId.INK_SEPOLIA,
      minBalance: toWei(1n),
      minHoldDays: 0,
      onChainPerkId: 2,
      name: "Berkshire Shareholder Access",
      description:
        "Hold 1 Berkshire Hathaway stock to activate the Berkshire partner webhook flow instantly.",
      benefitType: "discount",
      benefitValue: "shareholder_access",
      perkType: "continuous",
      activationMode: "verification_session",
      eligibilitySource: xBRKB.vaultAddress ? "wallet_plus_vault" : "wallet",
      vaultAddress: xBRKB.vaultAddress,
      balanceMethod: "sharesOf",
      isActive: true,
    },
    {
      partnerId: applePartner.id,
      tokenAddress: xAPPL.address.toLowerCase(),
      tokenSymbol: "xAPPL",
      chain: ChainId.INK_SEPOLIA,
      minBalance: toWei(50n),
      minHoldDays: 30,
      onChainPerkId: 3,
      name: "iCloud 1GB Storage",
      description:
        "Hold 50 Apple stocks for 30 days to unlock free 1GB iCloud storage.",
      benefitType: "storage",
      benefitValue: "1GB",
      perkType: "continuous",
      activationMode: "auto",
      eligibilitySource: xAPPL.vaultAddress ? "wallet_plus_vault" : "wallet",
      vaultAddress: xAPPL.vaultAddress,
      balanceMethod: "sharesOf",
      isActive: true,
    },
  ]).returning();

  await configureOnChainPerks(insertedPerks);

  // ─── Test user with active claim (for watcher invalidation testing) ───
  const testWallet = "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266"; // Anvil/Hardhat default #0

  const [testUser] = await db
    .insert(users)
    .values({})
    .returning();

  await db.insert(wallets).values({
    userId: testUser.id,
    chain: ChainId.INK_SEPOLIA,
    address: testWallet,
  });

  // Get the seeded perks back
  const berkshirePerk = insertedPerks.find(
    (p) => p.tokenSymbol === "xBRK.Bx" && p.minBalance === toWei(1n)
  )!;

  // Create active claim — simulate an already-activated Berkshire webhook-driven perk
  // If running against a local Anvil fork, create a real on-chain attestation so
  // the invalidation service can actually revoke it later.
  let claimAttestationUid: string;
  let claimTxHash: string;

  const localSchemaUid = process.env.LOCAL_SCHEMA_UID;
  const localMockToken = process.env.LOCAL_MOCK_TOKEN_ADDRESS;
  if (localSchemaUid && localMockToken) {
    console.log("\nCreating real on-chain attestation for test claim...");
    const { EASService } = await import("./src/services/attestation/eas.service");
    const easService = new EASService({
      easAddress: "0x4200000000000000000000000000000000000021",
      schemaUID: localSchemaUid as `0x${string}`,
      signerPrivateKey: (process.env.PRIVATE_KEY ||
        "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80") as `0x${string}`,
      rpcUrl: process.env.RPC_URL || "http://127.0.0.1:8545",
    });
      const result = await easService.createAttestation({
      token: localMockToken as `0x${string}`,
      minBalance: berkshirePerk.minBalance,
      perkId: berkshirePerk.onChainPerkId,
      wallet: testWallet as `0x${string}`,
      minHoldDays: berkshirePerk.minHoldDays,
    });
    claimAttestationUid = result.attestationUID;
    claimTxHash = result.txHash;
    console.log(`  Attestation UID: ${claimAttestationUid}`);
  } else {
    claimAttestationUid = "0x" + crypto.randomBytes(32).toString("hex");
    claimTxHash = "0x" + crypto.randomBytes(32).toString("hex");
  }

  const [testClaim] = await db
    .insert(claims)
    .values({
      userId: testUser.id,
      perkId: berkshirePerk.id,
      walletAddress: testWallet,
      chain: ChainId.INK_SEPOLIA,
      tokenAddress: xBRKB.address.toLowerCase(),
      attestationUid: claimAttestationUid,
      txHash: claimTxHash,
      status: "ACTIVE",
      balanceAtClaim: toWei(1n),
    })
    .returning();

  // Register wallet for tracking
  await db.insert(walletTokenTracking).values({
    walletAddress: testWallet,
    tokenAddress: xBRKB.address.toLowerCase(),
    chain: ChainId.INK_SEPOLIA,
    firstSeenAt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000), // 30 days ago
    hasActiveClaim: true,
  });

  console.log("=== xPerx Demo Credentials ===\n");
  console.log(`Partner: Netflix (${partner.id})`);
  console.log(`Publishable Key: ${publishableKey}`);
  console.log(`Secret Key:      ${secretKey}`);
  console.log(`Webhook URL:     http://localhost:4000/webhook`);
  console.log(`Webhook Secret:  ${webhookSecret}`);
  console.log(`\nPartner: Berkshire Hathaway (${berkshirePartner.id})`);
  console.log(`Publishable Key: ${berkshirePublishableKey}`);
  console.log(`Secret Key:      ${berkshireSecretKey}`);
  console.log(`Webhook URL:     http://localhost:4100/webhook`);
  console.log(`Webhook Secret:  ${berkshireWebhookSecret}`);
  console.log(`\nClient: VEST (${vestClient.id})`);
  console.log(`Secret Key:      ${vestSecretKey}`);
  console.log("\nDemo Perks:");
  console.log("  - Netflix Checkout Cashback (10 xNFLX, 0 days, transactional)");
  console.log("  - Berkshire Shareholder Access (1 xBRK.Bx, 0 days, continuous + webhooks)");
  console.log("  - iCloud 1GB Storage (50 xAPPL, 30 days)");
  console.log(`\n=== Test Claim (for watcher invalidation) ===\n`);
  console.log(`Test User:        ${testUser.id}`);
  console.log(`Test Wallet:      ${testWallet}`);
  console.log(`Claim ID:         ${testClaim.id}`);
  console.log(`Perk:             ${berkshirePerk.name} (min ${berkshirePerk.minBalance} xBRK.Bx)`);
  console.log(`Attestation UID:  ${claimAttestationUid}`);
  console.log(`Token Address:    ${xBRKB.address.toLowerCase()}`);
  console.log(`\nTo test invalidation in partner-demo, simulate a transfer:`);
  console.log(`  From:           ${testWallet}`);
  console.log(`  Token:          ${xBRKB.address.toLowerCase()}`);
  console.log(`  Chain:          ${ChainId.INK_SEPOLIA}`);
  console.log("\nSeed complete!");

  await sql.end();
  process.exit(0);
}

seed().catch((err) => {
  console.error("Seed failed:", err);
  process.exit(1);
});

async function configureOnChainPerks(
  seededPerks: Array<{
    tokenAddress: string;
    onChainPerkId: number;
    eligibilitySource: string;
    vaultAddress: string | null;
    balanceMethod: string | null;
  }>
) {
  const rpcUrl = process.env.RPC_URL;
  const signerPrivateKey = process.env.ATTESTATION_SIGNER_PRIVATE_KEY as
    | `0x${string}`
    | undefined;
  const resolverAddress = CHAIN_CONFIG[ChainId.INK_SEPOLIA]?.resolverAddress;

  if (!rpcUrl || !signerPrivateKey || !resolverAddress) {
    console.warn("Skipping on-chain perk source configuration: missing RPC/signer/resolver config.");
    return;
  }

  const easService = new EASService({
    easAddress: CHAIN_CONFIG[ChainId.INK_SEPOLIA].easAddress,
    schemaUID: CHAIN_CONFIG[ChainId.INK_SEPOLIA].schemaUID,
    resolverAddress,
    signerPrivateKey,
    rpcUrl,
    chain: CHAIN_CONFIG[ChainId.INK_SEPOLIA].chain,
  });

  const configuredTokens = new Set<string>();
  for (const perk of seededPerks) {
    const token = perk.tokenAddress.toLowerCase() as `0x${string}`;

    if (!configuredTokens.has(token)) {
      try {
        await easService.addSupportedToken(token);
      } catch (error) {
        console.warn(`Skipping addSupportedToken for ${token}:`, error);
      }
      configuredTokens.add(token);
    }

    try {
      await easService.configurePerkSource({
        token,
        perkId: perk.onChainPerkId,
        eligibilitySource:
          perk.eligibilitySource === "wallet_plus_vault"
            ? "wallet_plus_vault"
            : "wallet",
        vaultAddress: perk.vaultAddress as `0x${string}` | null,
        balanceMethod:
          perk.balanceMethod === "sharesOf" ? "sharesOf" : "balanceOf",
      });
    } catch (error) {
      console.warn(
        `Skipping source config for perk ${perk.onChainPerkId} (${token}):`,
        error
      );
    }
  }
}
