import {
  pgTable,
  text,
  integer,
  boolean,
  timestamp,
  uniqueIndex,
  index,
  pgEnum,
  customType,
} from "drizzle-orm/pg-core";

const bigintNumeric = customType<{ data: bigint; driverData: string }>({
  dataType() {
    return "numeric";
  },
  fromDriver(value: string): bigint {
    return BigInt(value);
  },
  toDriver(value: bigint): string {
    return value.toString();
  },
});
import { relations } from "drizzle-orm";
import { createId } from "@paralleldrive/cuid2";

// ─── Enums ──────────────────────────────────────

export const claimStatusEnum = pgEnum("claim_status", [
  "ACTIVE",
  "REVOKED",
  "EXPIRED",
  "PENDING_REACTIVATION",
  "SUPERSEDED",
  "CANCELLED",
]);

// ─── Users ──────────────────────────────────────

export const users = pgTable("users", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  wallets: many(wallets),
  claims: many(claims),
  clientUsers: many(clientUsers),
}));

// ─── Clients ─────────────────────────────────────

export const clients = pgTable("clients", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  secretKeyId: text("secret_key_id").notNull().unique(),
  secretKeyHash: text("secret_key_hash").notNull(),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const clientsRelations = relations(clients, ({ many }) => ({
  clientUsers: many(clientUsers),
}));

export const clientUsers = pgTable(
  "client_users",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    clientId: text("client_id")
      .notNull()
      .references(() => clients.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    externalUserId: text("external_user_id").notNull(),
    walletAddress: text("wallet_address").notNull(),
    chain: integer("chain").notNull(),
    metadata: text("metadata"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("client_users_client_external_idx").on(
      table.clientId,
      table.externalUserId
    ),
    index("client_users_user_id_idx").on(table.userId),
    index("client_users_wallet_chain_idx").on(table.walletAddress, table.chain),
  ]
);

export const clientUsersRelations = relations(clientUsers, ({ one }) => ({
  client: one(clients, { fields: [clientUsers.clientId], references: [clients.id] }),
  user: one(users, { fields: [clientUsers.userId], references: [users.id] }),
}));

// ─── Wallets ────────────────────────────────────

export const wallets = pgTable(
  "wallets",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    chain: integer("chain").notNull(),
    address: text("address").notNull(),
    siweProof: text("siwe_proof"),
    linkedAt: timestamp("linked_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("wallets_chain_address_idx").on(table.chain, table.address),
    index("wallets_user_id_idx").on(table.userId),
  ]
);

export const walletsRelations = relations(wallets, ({ one }) => ({
  user: one(users, { fields: [wallets.userId], references: [users.id] }),
}));

// ─── Partners ───────────────────────────────────

export const partners = pgTable("partners", {
  id: text("id").primaryKey().$defaultFn(() => createId()),
  companyName: text("company_name").notNull(),
  email: text("email").notNull().unique(),
  websiteUrl: text("website_url"),
  publishableKey: text("publishable_key").notNull().unique(),
  secretKeyId: text("secret_key_id").notNull().unique(),
  secretKeyHash: text("secret_key_hash").notNull(),
  webhookUrl: text("webhook_url"),
  webhookSecret: text("webhook_secret"),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const partnersRelations = relations(partners, ({ many }) => ({
  perks: many(perks),
  webhookLogs: many(webhookLogs),
}));

// ─── Perks ──────────────────────────────────────

export const perks = pgTable(
  "perks",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    partnerId: text("partner_id")
      .notNull()
      .references(() => partners.id),
    tokenAddress: text("token_address").notNull(),
    tokenSymbol: text("token_symbol").notNull(),
    chain: integer("chain").notNull(),
    minBalance: bigintNumeric("min_balance").notNull(),
    minHoldDays: integer("min_hold_days").default(7).notNull(),
    onChainPerkId: integer("on_chain_perk_id").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    benefitType: text("benefit_type").notNull(),
    benefitValue: text("benefit_value"),
    perkType: text("perk_type").default("continuous").notNull(),
    activationMode: text("activation_mode").default("auto").notNull(),
    eligibilitySource: text("eligibility_source").default("wallet").notNull(),
    vaultAddress: text("vault_address"),
    balanceMethod: text("balance_method").default("balanceOf").notNull(),
    maxRedemptions: integer("max_redemptions"),
    cooldownDays: integer("cooldown_days").default(0).notNull(),
    isActive: boolean("is_active").default(true).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at").defaultNow().notNull(),
  },
  (table) => [
    index("perks_token_chain_idx").on(table.tokenAddress, table.chain),
  ]
);

export const perksRelations = relations(perks, ({ one, many }) => ({
  partner: one(partners, {
    fields: [perks.partnerId],
    references: [partners.id],
  }),
  claims: many(claims),
}));

// ─── Claims ─────────────────────────────────────

export const claims = pgTable(
  "claims",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    perkId: text("perk_id")
      .notNull()
      .references(() => perks.id),
    walletAddress: text("wallet_address").notNull(),
    chain: integer("chain").notNull(),
    tokenAddress: text("token_address").notNull(),
    attestationUid: text("attestation_uid").notNull().unique(),
    txHash: text("tx_hash").notNull(),
    status: claimStatusEnum("status").default("ACTIVE").notNull(),
    balanceAtClaim: bigintNumeric("balance_at_claim").notNull(),
    balanceAtRevocation: bigintNumeric("balance_at_revocation"),
    claimedAt: timestamp("claimed_at").defaultNow().notNull(),
    revokedAt: timestamp("revoked_at"),
    revokedReason: text("revoked_reason"),
    revocationTxHash: text("revocation_tx_hash"),
    reactivationEligibleAt: timestamp("reactivation_eligible_at"),
    previousClaimId: text("previous_claim_id"),
  },
  (table) => [
    index("claims_wallet_token_status_idx").on(
      table.walletAddress,
      table.tokenAddress,
      table.chain,
      table.status
    ),
    index("claims_user_status_idx").on(table.userId, table.status),
    index("claims_attestation_uid_idx").on(table.attestationUid),
  ]
);

export const claimsRelations = relations(claims, ({ one }) => ({
  user: one(users, { fields: [claims.userId], references: [users.id] }),
  perk: one(perks, { fields: [claims.perkId], references: [perks.id] }),
}));

// ─── Wallet Token Tracking ──────────────────────

export const walletTokenTracking = pgTable(
  "wallet_token_tracking",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    walletAddress: text("wallet_address").notNull(),
    tokenAddress: text("token_address").notNull(),
    chain: integer("chain").notNull(),
    firstSeenAt: timestamp("first_seen_at").defaultNow().notNull(),
    walletBalance: bigintNumeric("wallet_balance"),
    vaultBalance: bigintNumeric("vault_balance"),
    effectiveBalance: bigintNumeric("effective_balance"),
    vaultAddress: text("vault_address"),
    balanceMethod: text("balance_method"),
    lastBalanceCheck: bigintNumeric("last_balance_check"),
    lastSyncedAt: timestamp("last_synced_at"),
    hasActiveClaim: boolean("has_active_claim").default(false).notNull(),
  },
  (table) => [
    uniqueIndex("wtt_wallet_token_chain_idx").on(
      table.walletAddress,
      table.tokenAddress,
      table.chain
    ),
    index("wtt_active_claim_idx").on(table.hasActiveClaim),
  ]
);

// ─── Webhook Logs ───────────────────────────────

export const webhookLogs = pgTable(
  "webhook_logs",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    partnerId: text("partner_id")
      .notNull()
      .references(() => partners.id),
    event: text("event").notNull(),
    payload: text("payload").notNull(),
    status: text("status").default("pending").notNull(),
    httpStatus: integer("http_status"),
    responseBody: text("response_body"),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(7).notNull(),
    nextRetryAt: timestamp("next_retry_at"),
    lastAttemptAt: timestamp("last_attempt_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("webhook_logs_partner_status_idx").on(
      table.partnerId,
      table.status
    ),
    index("webhook_logs_status_retry_idx").on(
      table.status,
      table.nextRetryAt
    ),
  ]
);

export const webhookLogsRelations = relations(webhookLogs, ({ one }) => ({
  partner: one(partners, {
    fields: [webhookLogs.partnerId],
    references: [partners.id],
  }),
}));

// ─── Verification Sessions ─────────────────────

export const sessionStatusEnum = pgEnum("session_status", [
  "pending",
  "scanned",
  "verifying",
  "verified",
  "failed",
  "expired",
]);

export const verificationSessions = pgTable(
  "verification_sessions",
  {
    id: text("id").primaryKey().$defaultFn(() => createId()),
    partnerId: text("partner_id")
      .notNull()
      .references(() => partners.id),
    perkId: text("perk_id").references(() => perks.id),
    status: sessionStatusEnum("status").default("pending").notNull(),
    nonce: text("nonce").notNull().unique(),
    shortCode: text("short_code"),
    ttlSeconds: integer("ttl_seconds").default(300).notNull(),
    metadata: text("metadata"),
    // Filled after scan
    userId: text("user_id").references(() => users.id),
    walletAddress: text("wallet_address"),
    chain: integer("chain"),
    // Filled after verification
    claimId: text("claim_id"),
    attestationUid: text("attestation_uid"),
    txHash: text("tx_hash"),
    errorCode: text("error_code"),
    errorMessage: text("error_message"),
    // Timestamps
    expiresAt: timestamp("expires_at").notNull(),
    scannedAt: timestamp("scanned_at"),
    verifiedAt: timestamp("verified_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("vs_partner_status_idx").on(table.partnerId, table.status),
    index("vs_nonce_idx").on(table.nonce),
    index("vs_short_code_idx").on(table.shortCode),
  ]
);
