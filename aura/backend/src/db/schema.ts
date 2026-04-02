import {
  pgTable,
  uuid,
  text,
  numeric,
  timestamp,
  integer,
} from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").unique().notNull(),
  passwordHash: text("password_hash").notNull(),
  walletAddress: text("wallet_address").unique().notNull(),
  walletEncryptedKey: text("wallet_encrypted_key").notNull(),
  solanaAddress: text("solana_address"),
  solanaSecretKey: text("solana_secret_key"),
  bridgeCustomerId: text("bridge_customer_id"),
  bridgeCardAccountId: text("bridge_card_account_id"),
  xperxSyncStatus: text("xperx_sync_status").default("pending").notNull(),
  xperxLastSyncAt: timestamp("xperx_last_sync_at", { withTimezone: true }),
  xperxLastSyncError: text("xperx_last_sync_error"),
  xperxPerksCache: text("xperx_perks_cache"),
  xperxDemoState: text("xperx_demo_state"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const transactions = pgTable("transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .references(() => users.id)
    .notNull(),
  merchant: text("merchant").notNull(),
  amountUsd: numeric("amount_usd", { precision: 12, scale: 2 }).notNull(),
  cashbackToken: text("cashback_token"),
  cashbackAmount: numeric("cashback_amount", { precision: 30, scale: 18 }),
  cashbackValueUsd: numeric("cashback_value_usd", { precision: 12, scale: 2 }),
  debtAfter: numeric("debt_after", { precision: 12, scale: 2 }),
  collateralValueAfter: numeric("collateral_value_after", { precision: 12, scale: 2 }),
  eulerBorrowTxHash: text("euler_borrow_tx_hash"),
  eulerDepositTxHash: text("euler_deposit_tx_hash"),
  bridgeTransactionId: text("bridge_transaction_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
});

export const perkUnlocks = pgTable("perk_unlocks", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .references(() => users.id)
    .notNull(),
  tokenSymbol: text("token_symbol").notNull(),
  unlockedAt: timestamp("unlocked_at", { withTimezone: true }).defaultNow(),
  threshold: numeric("threshold", { precision: 12, scale: 4 }),
  balanceAtUnlock: numeric("balance_at_unlock", { precision: 30, scale: 18 }),
});

export const xperxSyncJobs = pgTable("xperx_sync_jobs", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id")
    .references(() => users.id)
    .notNull(),
  jobType: text("job_type").notNull(),
  status: text("status").default("pending").notNull(),
  attempts: integer("attempts").default(0).notNull(),
  maxAttempts: integer("max_attempts").default(5).notNull(),
  availableAt: timestamp("available_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  lastError: text("last_error"),
  payload: text("payload"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
});
