import { Database } from "bun:sqlite";
import type {
  PartnerEntitlementState,
  PerkWebhookEnvelope,
} from "@xperx/partner-sdk";

export interface StoredPartnerConfig {
  backendBaseUrl: string;
  partnerSecretKey: string | null;
  partnerToken: string | null;
  webhookSecret: string | null;
  registeredWebhookUrl: string | null;
  partnerId: string | null;
  connectedAt: string | null;
  lastConnectionError: string | null;
  updatedAt: string;
}

export interface WebhookInboxRecord {
  id: number;
  webhookEventId: string | null;
  eventType: string | null;
  apiVersion: string | null;
  headers: Record<string, string>;
  rawBody: string;
  verificationStatus: "valid" | "invalid";
  verificationReason: string | null;
  receivedAt: string;
  processedAt: string | null;
  applyStatus: "applied" | "ignored" | "rejected";
  projectionKey: string | null;
  parsedPayload: unknown | null;
}

export interface EntitlementProjectionRecord extends PartnerEntitlementState {
  projectionKey: string;
  previousClaimId: string | null;
  firstSeenAt: string;
  payload: unknown | null;
}

export interface AttestationVerificationRecord {
  id: string;
  attestationUid: string;
  ok: boolean;
  response: unknown | null;
  errorMessage: string | null;
  requestedAt: string;
}

export interface SimulationRunRecord {
  id: string;
  request: unknown;
  ok: boolean;
  statusCode: number;
  response: unknown | null;
  errorMessage: string | null;
  requestedAt: string;
  corrChain: string | null;
  corrToken: string | null;
  corrFrom: string | null;
  corrTo: string | null;
  matchedInboxId: number | null;
  matchedAt: string | null;
}

export interface WebhookInboxInsert {
  webhookEventId?: string | null;
  eventType?: string | null;
  apiVersion?: string | null;
  headers: Record<string, string>;
  rawBody: string;
  verificationStatus: "valid" | "invalid";
  verificationReason?: string | null;
  receivedAt: string;
  processedAt?: string | null;
  applyStatus: "applied" | "ignored" | "rejected";
  projectionKey?: string | null;
  parsedPayload?: unknown | null;
}

function parseJson<T>(value: string | null): T | null {
  if (!value) return null;

  try {
    return JSON.parse(value) as T;
  } catch {
    return null;
  }
}

function stringify(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  return JSON.stringify(value);
}

export function buildProjectionKey(
  partnerUserKey: string,
  perkId: string
): string {
  return `${partnerUserKey}:${perkId}`;
}

export class DemoStore {
  private readonly db: Database;

  constructor(path: string) {
    this.db = new Database(path, { create: true });
    this.migrate();
  }

  close() {
    this.db.close();
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS partner_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        backend_base_url TEXT NOT NULL,
        partner_secret_key TEXT,
        partner_token TEXT,
        webhook_secret TEXT,
        registered_webhook_url TEXT,
        partner_id TEXT,
        connected_at TEXT,
        last_connection_error TEXT,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS webhook_inbox (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        webhook_event_id TEXT,
        event_type TEXT,
        api_version TEXT,
        headers_json TEXT NOT NULL,
        raw_body TEXT NOT NULL,
        verification_status TEXT NOT NULL,
        verification_reason TEXT,
        received_at TEXT NOT NULL,
        processed_at TEXT,
        apply_status TEXT NOT NULL,
        projection_key TEXT,
        parsed_payload_json TEXT
      );

      CREATE TABLE IF NOT EXISTS entitlement_projections (
        projection_key TEXT PRIMARY KEY,
        partner_user_key TEXT NOT NULL,
        perk_id TEXT NOT NULL,
        claim_id TEXT NOT NULL,
        previous_claim_id TEXT,
        attestation_uid TEXT NOT NULL,
        status TEXT NOT NULL,
        reason TEXT NOT NULL,
        wallet_address TEXT NOT NULL,
        last_event_id TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        first_seen_at TEXT NOT NULL,
        payload_json TEXT
      );

      CREATE TABLE IF NOT EXISTS attestation_verifications (
        id TEXT PRIMARY KEY,
        attestation_uid TEXT NOT NULL,
        ok INTEGER NOT NULL,
        response_json TEXT,
        error_message TEXT,
        requested_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS simulation_runs (
        id TEXT PRIMARY KEY,
        request_json TEXT NOT NULL,
        ok INTEGER NOT NULL,
        status_code INTEGER NOT NULL,
        response_json TEXT,
        error_message TEXT,
        requested_at TEXT NOT NULL,
        corr_chain TEXT,
        corr_token TEXT,
        corr_from TEXT,
        corr_to TEXT,
        matched_inbox_id INTEGER,
        matched_at TEXT
      );

      CREATE INDEX IF NOT EXISTS webhook_inbox_received_at_idx
        ON webhook_inbox (received_at DESC);
      CREATE INDEX IF NOT EXISTS entitlement_projections_updated_at_idx
        ON entitlement_projections (updated_at DESC);
      CREATE INDEX IF NOT EXISTS attestation_verifications_requested_at_idx
        ON attestation_verifications (requested_at DESC);
      CREATE INDEX IF NOT EXISTS simulation_runs_requested_at_idx
        ON simulation_runs (requested_at DESC);
    `);
  }

  getConfig(): StoredPartnerConfig | null {
    const row = this.db
      .query(
        `SELECT backend_base_url, partner_secret_key, partner_token, webhook_secret,
                registered_webhook_url, partner_id, connected_at,
                last_connection_error, updated_at
           FROM partner_config
          WHERE id = 1`
      )
      .get() as
      | {
          backend_base_url: string;
          partner_secret_key: string | null;
          partner_token: string | null;
          webhook_secret: string | null;
          registered_webhook_url: string | null;
          partner_id: string | null;
          connected_at: string | null;
          last_connection_error: string | null;
          updated_at: string;
        }
      | null;

    if (!row) return null;

    return {
      backendBaseUrl: row.backend_base_url,
      partnerSecretKey: row.partner_secret_key,
      partnerToken: row.partner_token,
      webhookSecret: row.webhook_secret,
      registeredWebhookUrl: row.registered_webhook_url,
      partnerId: row.partner_id,
      connectedAt: row.connected_at,
      lastConnectionError: row.last_connection_error,
      updatedAt: row.updated_at,
    };
  }

  saveConfig(patch: Partial<StoredPartnerConfig> & { backendBaseUrl: string }) {
    const current = this.getConfig();
    const next: StoredPartnerConfig = {
      backendBaseUrl: patch.backendBaseUrl ?? current?.backendBaseUrl ?? "",
      partnerSecretKey:
        patch.partnerSecretKey !== undefined
          ? patch.partnerSecretKey
          : (current?.partnerSecretKey ?? null),
      partnerToken:
        patch.partnerToken !== undefined
          ? patch.partnerToken
          : (current?.partnerToken ?? null),
      webhookSecret:
        patch.webhookSecret !== undefined
          ? patch.webhookSecret
          : (current?.webhookSecret ?? null),
      registeredWebhookUrl:
        patch.registeredWebhookUrl !== undefined
          ? patch.registeredWebhookUrl
          : (current?.registeredWebhookUrl ?? null),
      partnerId:
        patch.partnerId !== undefined ? patch.partnerId : (current?.partnerId ?? null),
      connectedAt:
        patch.connectedAt !== undefined
          ? patch.connectedAt
          : (current?.connectedAt ?? null),
      lastConnectionError:
        patch.lastConnectionError !== undefined
          ? patch.lastConnectionError
          : (current?.lastConnectionError ?? null),
      updatedAt: patch.updatedAt ?? new Date().toISOString(),
    };

    this.db
      .query(
        `INSERT INTO partner_config (
            id, backend_base_url, partner_secret_key, partner_token, webhook_secret,
            registered_webhook_url, partner_id, connected_at,
            last_connection_error, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
            backend_base_url = excluded.backend_base_url,
            partner_secret_key = excluded.partner_secret_key,
            partner_token = excluded.partner_token,
            webhook_secret = excluded.webhook_secret,
            registered_webhook_url = excluded.registered_webhook_url,
            partner_id = excluded.partner_id,
            connected_at = excluded.connected_at,
            last_connection_error = excluded.last_connection_error,
            updated_at = excluded.updated_at`
      )
      .run(
        1,
        next.backendBaseUrl,
        next.partnerSecretKey,
        next.partnerToken,
        next.webhookSecret,
        next.registeredWebhookUrl,
        next.partnerId,
        next.connectedAt,
        next.lastConnectionError,
        next.updatedAt
      );

    return next;
  }

  recordWebhookInbox(entry: WebhookInboxInsert): number {
    const result = this.db
      .query(
        `INSERT INTO webhook_inbox (
            webhook_event_id, event_type, api_version, headers_json, raw_body,
            verification_status, verification_reason, received_at, processed_at,
            apply_status, projection_key, parsed_payload_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.webhookEventId ?? null,
        entry.eventType ?? null,
        entry.apiVersion ?? null,
        JSON.stringify(entry.headers),
        entry.rawBody,
        entry.verificationStatus,
        entry.verificationReason ?? null,
        entry.receivedAt,
        entry.processedAt ?? null,
        entry.applyStatus,
        entry.projectionKey ?? null,
        stringify(entry.parsedPayload)
      );
    return Number(result.lastInsertRowid);
  }

  getProjection(
    partnerUserKey: string,
    perkId: string
  ): PartnerEntitlementState | null {
    const projectionKey = buildProjectionKey(partnerUserKey, perkId);
    const row = this.db
      .query(
        `SELECT partner_user_key, perk_id, claim_id, attestation_uid, status,
                reason, wallet_address, last_event_id, updated_at
           FROM entitlement_projections
          WHERE projection_key = ?`
      )
      .get(projectionKey) as
      | {
          partner_user_key: string;
          perk_id: string;
          claim_id: string;
          attestation_uid: string;
          status: PartnerEntitlementState["status"];
          reason: string;
          wallet_address: string;
          last_event_id: string;
          updated_at: string;
        }
      | null;

    if (!row) return null;

    return {
      partnerUserKey: row.partner_user_key,
      perkId: row.perk_id,
      claimId: row.claim_id,
      attestationUid: row.attestation_uid,
      status: row.status,
      reason: row.reason,
      walletAddress: row.wallet_address,
      lastEventId: row.last_event_id,
      updatedAt: row.updated_at,
    };
  }

  saveProjection(state: PartnerEntitlementState, event: PerkWebhookEnvelope) {
    const projectionKey = buildProjectionKey(state.partnerUserKey, state.perkId);
    const existing = this.listEntitlements().find(
      (item) => item.projectionKey === projectionKey
    );
    const firstSeenAt = existing?.firstSeenAt ?? new Date().toISOString();

    this.db
      .query(
        `INSERT INTO entitlement_projections (
            projection_key, partner_user_key, perk_id, claim_id, previous_claim_id,
            attestation_uid, status, reason, wallet_address, last_event_id,
            updated_at, first_seen_at, payload_json
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(projection_key) DO UPDATE SET
            partner_user_key = excluded.partner_user_key,
            perk_id = excluded.perk_id,
            claim_id = excluded.claim_id,
            previous_claim_id = excluded.previous_claim_id,
            attestation_uid = excluded.attestation_uid,
            status = excluded.status,
            reason = excluded.reason,
            wallet_address = excluded.wallet_address,
            last_event_id = excluded.last_event_id,
            updated_at = excluded.updated_at,
            first_seen_at = excluded.first_seen_at,
            payload_json = excluded.payload_json`
      )
      .run(
        projectionKey,
        state.partnerUserKey,
        state.perkId,
        state.claimId,
        event.data.claim.previousClaimId ?? null,
        state.attestationUid,
        state.status,
        state.reason,
        state.walletAddress,
        state.lastEventId,
        state.updatedAt,
        firstSeenAt,
        JSON.stringify(event)
      );
  }

  recordVerification(entry: AttestationVerificationRecord) {
    this.db
      .query(
        `INSERT INTO attestation_verifications (
            id, attestation_uid, ok, response_json, error_message, requested_at
         ) VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        entry.attestationUid,
        entry.ok ? 1 : 0,
        stringify(entry.response),
        entry.errorMessage,
        entry.requestedAt
      );
  }

  recordSimulation(entry: SimulationRunRecord) {
    this.db
      .query(
        `INSERT INTO simulation_runs (
            id, request_json, ok, status_code, response_json, error_message, requested_at,
            corr_chain, corr_token, corr_from, corr_to
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        entry.id,
        JSON.stringify(entry.request),
        entry.ok ? 1 : 0,
        entry.statusCode,
        stringify(entry.response),
        entry.errorMessage,
        entry.requestedAt,
        entry.corrChain,
        entry.corrToken,
        entry.corrFrom,
        entry.corrTo
      );
  }

  listWebhookInbox(limit = 25): WebhookInboxRecord[] {
    const rows = this.db
      .query(
        `SELECT id, webhook_event_id, event_type, api_version, headers_json, raw_body,
                verification_status, verification_reason, received_at,
                processed_at, apply_status, projection_key, parsed_payload_json
           FROM webhook_inbox
          ORDER BY received_at DESC
          LIMIT ?`
      )
      .all(limit) as Array<{
      id: number;
      webhook_event_id: string | null;
      event_type: string | null;
      api_version: string | null;
      headers_json: string;
      raw_body: string;
      verification_status: "valid" | "invalid";
      verification_reason: string | null;
      received_at: string;
      processed_at: string | null;
      apply_status: "applied" | "ignored" | "rejected";
      projection_key: string | null;
      parsed_payload_json: string | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      webhookEventId: row.webhook_event_id,
      eventType: row.event_type,
      apiVersion: row.api_version,
      headers: parseJson<Record<string, string>>(row.headers_json) ?? {},
      rawBody: row.raw_body,
      verificationStatus: row.verification_status,
      verificationReason: row.verification_reason,
      receivedAt: row.received_at,
      processedAt: row.processed_at,
      applyStatus: row.apply_status,
      projectionKey: row.projection_key,
      parsedPayload: parseJson(row.parsed_payload_json),
    }));
  }

  listEntitlements(limit = 25): EntitlementProjectionRecord[] {
    const rows = this.db
      .query(
        `SELECT projection_key, partner_user_key, perk_id, claim_id, previous_claim_id,
                attestation_uid, status, reason, wallet_address, last_event_id,
                updated_at, first_seen_at, payload_json
           FROM entitlement_projections
          ORDER BY updated_at DESC
          LIMIT ?`
      )
      .all(limit) as Array<{
      projection_key: string;
      partner_user_key: string;
      perk_id: string;
      claim_id: string;
      previous_claim_id: string | null;
      attestation_uid: string;
      status: PartnerEntitlementState["status"];
      reason: string;
      wallet_address: string;
      last_event_id: string;
      updated_at: string;
      first_seen_at: string;
      payload_json: string | null;
    }>;

    return rows.map((row) => ({
      projectionKey: row.projection_key,
      partnerUserKey: row.partner_user_key,
      perkId: row.perk_id,
      claimId: row.claim_id,
      previousClaimId: row.previous_claim_id,
      attestationUid: row.attestation_uid,
      status: row.status,
      reason: row.reason,
      walletAddress: row.wallet_address,
      lastEventId: row.last_event_id,
      updatedAt: row.updated_at,
      firstSeenAt: row.first_seen_at,
      payload: parseJson(row.payload_json),
    }));
  }

  listVerifications(limit = 12): AttestationVerificationRecord[] {
    const rows = this.db
      .query(
        `SELECT id, attestation_uid, ok, response_json, error_message, requested_at
           FROM attestation_verifications
          ORDER BY requested_at DESC
          LIMIT ?`
      )
      .all(limit) as Array<{
      id: string;
      attestation_uid: string;
      ok: number;
      response_json: string | null;
      error_message: string | null;
      requested_at: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      attestationUid: row.attestation_uid,
      ok: Boolean(row.ok),
      response: parseJson(row.response_json),
      errorMessage: row.error_message,
      requestedAt: row.requested_at,
    }));
  }

  listSimulations(limit = 12): SimulationRunRecord[] {
    const rows = this.db
      .query(
        `SELECT id, request_json, ok, status_code, response_json, error_message, requested_at,
                corr_chain, corr_token, corr_from, corr_to, matched_inbox_id, matched_at
           FROM simulation_runs
          ORDER BY requested_at DESC
          LIMIT ?`
      )
      .all(limit) as Array<{
      id: string;
      request_json: string;
      ok: number;
      status_code: number;
      response_json: string | null;
      error_message: string | null;
      requested_at: string;
      corr_chain: string | null;
      corr_token: string | null;
      corr_from: string | null;
      corr_to: string | null;
      matched_inbox_id: number | null;
      matched_at: string | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      request: parseJson(row.request_json),
      ok: Boolean(row.ok),
      statusCode: row.status_code,
      response: parseJson(row.response_json),
      errorMessage: row.error_message,
      requestedAt: row.requested_at,
      corrChain: row.corr_chain,
      corrToken: row.corr_token,
      corrFrom: row.corr_from,
      corrTo: row.corr_to,
      matchedInboxId: row.matched_inbox_id,
      matchedAt: row.matched_at,
    }));
  }

  findUnmatchedSimulations(limit = 10): SimulationRunRecord[] {
    const rows = this.db
      .query(
        `SELECT id, request_json, ok, status_code, response_json, error_message, requested_at,
                corr_chain, corr_token, corr_from, corr_to, matched_inbox_id, matched_at
           FROM simulation_runs
          WHERE ok = 1 AND matched_inbox_id IS NULL AND corr_chain IS NOT NULL
          ORDER BY requested_at DESC
          LIMIT ?`
      )
      .all(limit) as Array<{
      id: string;
      request_json: string;
      ok: number;
      status_code: number;
      response_json: string | null;
      error_message: string | null;
      requested_at: string;
      corr_chain: string | null;
      corr_token: string | null;
      corr_from: string | null;
      corr_to: string | null;
      matched_inbox_id: number | null;
      matched_at: string | null;
    }>;

    return rows.map((row) => ({
      id: row.id,
      request: parseJson(row.request_json),
      ok: Boolean(row.ok),
      statusCode: row.status_code,
      response: parseJson(row.response_json),
      errorMessage: row.error_message,
      requestedAt: row.requested_at,
      corrChain: row.corr_chain,
      corrToken: row.corr_token,
      corrFrom: row.corr_from,
      corrTo: row.corr_to,
      matchedInboxId: row.matched_inbox_id,
      matchedAt: row.matched_at,
    }));
  }

  matchSimulationToWebhook(simId: string, inboxId: number, matchedAt: string) {
    this.db
      .query(
        `UPDATE simulation_runs SET matched_inbox_id = ?, matched_at = ? WHERE id = ?`
      )
      .run(inboxId, matchedAt, simId);
  }
}
