import {
  createWalletClient,
  createPublicClient,
  http,
  parseAbi,
  defineChain,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  XPerxPartnerClient,
  verifyWebhookSignature,
  type PartnerVerificationResult,
  type PerkWebhookEnvelope,
} from "@xperx/partner-sdk";
import { normalizeBaseUrl, resolvePublicBaseUrl, type DemoEnv } from "./config";
import {
  buildProjectionKey,
  DemoStore,
  type StoredPartnerConfig,
  type AttestationVerificationRecord,
  type SimulationRunRecord,
} from "./storage";
import { appCss, appJs, renderConsolePage, renderLandingPage } from "./ui";

const erc20TransferAbi = parseAbi([
  "function transfer(address to, uint256 amount) returns (bool)",
]);

export interface TransferSender {
  walletA: string;
  walletB: string;
  tokenAddress: string;
  chainId: number;
  send(
    direction: "revoke" | "reactivate",
    amount: bigint
  ): Promise<{
    hash: string;
    from: string;
    to: string;
    blockNumber: number;
  }>;
}

export function createTransferSender(env: DemoEnv): TransferSender | null {
  if (!env.rpcUrl || !env.walletAKey || !env.walletBKey || !env.tokenAddress) {
    return null;
  }

  const chain = defineChain({
    id: env.chainId,
    name: "Demo Chain",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [env.rpcUrl] } },
  });

  const accountA = privateKeyToAccount(env.walletAKey as `0x${string}`);
  const accountB = privateKeyToAccount(env.walletBKey as `0x${string}`);
  const transport = http(env.rpcUrl);

  const walletA = createWalletClient({ account: accountA, chain, transport });
  const walletB = createWalletClient({ account: accountB, chain, transport });
  const publicClient = createPublicClient({ chain, transport });

  const tokenAddress = env.tokenAddress as `0x${string}`;

  return {
    walletA: accountA.address.toLowerCase(),
    walletB: accountB.address.toLowerCase(),
    tokenAddress: tokenAddress.toLowerCase(),
    chainId: env.chainId,

    async send(direction, amount) {
      const sender = direction === "revoke" ? walletA : walletB;
      const to = direction === "revoke" ? accountB.address : accountA.address;

      const hash = await sender.writeContract({
        address: tokenAddress,
        abi: erc20TransferAbi,
        functionName: "transfer",
        args: [to, amount],
      });

      const receipt = await publicClient.waitForTransactionReceipt({ hash });

      return {
        hash,
        from: sender.account.address.toLowerCase(),
        to: to.toLowerCase(),
        blockNumber: Number(receipt.blockNumber),
      };
    },
  };
}

interface AppDependencies {
  env: DemoEnv;
  store: DemoStore;
  fetchImpl?: typeof fetch;
  now?: () => Date;
  transferSender?: TransferSender | null;
}

interface ConnectBody {
  mode?: "seeded" | "manual";
  backendBaseUrl?: string;
  partnerSecretKey?: string;
}

interface RegisterBody {
  webhookUrl?: string;
}

interface VerifyBody {
  attestationUid?: string;
}

interface TransferBody {
  direction?: "revoke" | "reactivate";
  amount?: string;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}

function html(markup: string): Response {
  return new Response(markup, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
    },
  });
}

function text(body: string, contentType: string): Response {
  return new Response(body, {
    headers: {
      "Content-Type": contentType,
    },
  });
}

function errorResponse(status: number, message: string, details?: unknown): Response {
  return json(
    {
      error: {
        message,
        ...(details === undefined ? {} : { details }),
      },
    },
    status
  );
}

function maskSecret(secret: string | null): string | null {
  if (!secret) return null;
  if (secret.length <= 8) return "••••";
  return `${secret.slice(0, 6)}••••${secret.slice(-4)}`;
}

function createId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "")}`;
}

function parseBackendMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return fallback;

  const error = (payload as { error?: { message?: string } }).error;
  if (error?.message) return error.message;

  const message = (payload as { message?: string }).message;
  return message ?? fallback;
}

async function parseJsonBody<T>(request: Request): Promise<T> {
  const body = (await request.json().catch(() => null)) as T | null;
  if (!body) {
    throw new Error("Malformed JSON body");
  }

  return body;
}

function getStoredConfig(env: DemoEnv, store: DemoStore): StoredPartnerConfig {
  const config = store.getConfig();

  return (
    config ?? {
      backendBaseUrl: env.backendBaseUrl,
      partnerSecretKey: null,
      partnerToken: null,
      webhookSecret: null,
      registeredWebhookUrl: null,
      partnerId: null,
      connectedAt: null,
      lastConnectionError: null,
      updatedAt: new Date(0).toISOString(),
    }
  );
}

async function authenticatePartner(
  fetchImpl: typeof fetch,
  baseUrl: string,
  partnerSecretKey: string
): Promise<{ token: string; partnerId: string }> {
  const response = await fetchImpl(`${baseUrl}/auth/partner`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      apiKey: partnerSecretKey,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | { token?: string; partnerId?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !payload?.token || !payload.partnerId) {
    throw new Error(
      parseBackendMessage(payload, `Partner authentication failed with ${response.status}`)
    );
  }

  return {
    token: payload.token,
    partnerId: payload.partnerId,
  };
}

function createPartnerClient(
  config: StoredPartnerConfig,
  fetchImpl: typeof fetch
): XPerxPartnerClient {
  return new XPerxPartnerClient({
    apiKey: config.partnerSecretKey ?? "",
    webhookSecret: config.webhookSecret ?? "",
    baseUrl: config.backendBaseUrl,
    fetch: fetchImpl,
  });
}

const TRACE_TIMEOUT_MS = 30_000;

function computeTrace(
  sim: SimulationRunRecord,
  nowMs: number
): { status: "waiting" | "matched" | "timeout" | "error"; elapsedMs: number; matchedInboxId: number | null } {
  if (!sim.ok) {
    return { status: "error", elapsedMs: 0, matchedInboxId: null };
  }
  if (sim.matchedInboxId != null && sim.matchedAt) {
    const elapsedMs = new Date(sim.matchedAt).getTime() - new Date(sim.requestedAt).getTime();
    return { status: "matched", elapsedMs, matchedInboxId: sim.matchedInboxId };
  }
  const elapsedMs = nowMs - new Date(sim.requestedAt).getTime();
  if (elapsedMs > TRACE_TIMEOUT_MS) {
    return { status: "timeout", elapsedMs, matchedInboxId: null };
  }
  return { status: "waiting", elapsedMs, matchedInboxId: null };
}

function buildStatePayload(
  env: DemoEnv,
  store: DemoStore,
  requestUrl: URL,
  nowMs: number,
  transferSender: TransferSender | null
): Record<string, unknown> {
  const config = getStoredConfig(env, store);
  const suggestedWebhookUrl = `${resolvePublicBaseUrl(env, requestUrl)}/webhook`;
  const simulations = store.listSimulations().map((sim) => ({
    ...sim,
    trace: computeTrace(sim, nowMs),
  }));

  return {
    config: {
      backendBaseUrl: config.backendBaseUrl,
      hasPartnerSecretKey: Boolean(config.partnerSecretKey),
      partnerSecretPreview: maskSecret(config.partnerSecretKey),
      hasWebhookSecret: Boolean(config.webhookSecret),
      webhookSecretPreview: maskSecret(config.webhookSecret),
      registeredWebhookUrl: config.registeredWebhookUrl,
      suggestedWebhookUrl,
      partnerId: config.partnerId,
      connectedAt: config.connectedAt,
      lastConnectionError: config.lastConnectionError,
    },
    seeded: {
      available: Boolean(env.seededPartnerSecretKey),
    },
    transfer: {
      enabled: Boolean(transferSender),
      walletA: transferSender?.walletA ?? null,
      walletB: transferSender?.walletB ?? null,
      tokenAddress: transferSender?.tokenAddress ?? null,
      chainId: transferSender?.chainId ?? env.chainId,
    },
    inbox: store.listWebhookInbox(),
    entitlements: store.listEntitlements(),
    verifications: store.listVerifications(),
    simulations,
  };
}

export function createApp(deps: AppDependencies) {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? (() => new Date());

  const transferSender: TransferSender | null =
    deps.transferSender !== undefined
      ? deps.transferSender
      : createTransferSender(deps.env);

  return {
    fetch: async (request: Request): Promise<Response> => {
      const url = new URL(request.url);

      if (request.method === "GET" && url.pathname === "/") {
        return html(renderLandingPage());
      }

      if (request.method === "GET" && url.pathname === "/console") {
        return html(renderConsolePage());
      }

      if (request.method === "GET" && url.pathname === "/app.css") {
        return text(appCss, "text/css; charset=utf-8");
      }

      if (request.method === "GET" && url.pathname === "/app.js") {
        return text(appJs, "text/javascript; charset=utf-8");
      }

      if (request.method === "GET" && url.pathname === "/api/state") {
        return json(buildStatePayload(deps.env, deps.store, url, now().getTime(), transferSender));
      }

      if (request.method === "POST" && url.pathname === "/api/connect") {
        try {
          const body = await parseJsonBody<ConnectBody>(request);
          const baseUrl = normalizeBaseUrl(
            body.backendBaseUrl?.trim() ||
              getStoredConfig(deps.env, deps.store).backendBaseUrl ||
              deps.env.backendBaseUrl
          );
          const partnerSecretKey =
            body.mode === "seeded"
              ? deps.env.seededPartnerSecretKey
              : body.partnerSecretKey?.trim() || null;

          if (!partnerSecretKey) {
            return errorResponse(
              400,
              body.mode === "seeded"
                ? "Seeded partner credentials are not configured in the demo environment"
                : "Partner secret key is required"
            );
          }

          const session = await authenticatePartner(fetchImpl, baseUrl, partnerSecretKey);

          const config = deps.store.saveConfig({
            backendBaseUrl: baseUrl,
            partnerSecretKey,
            partnerToken: session.token,
            partnerId: session.partnerId,
            connectedAt: now().toISOString(),
            lastConnectionError: null,
          });

          return json({
            connected: true,
            partnerId: config.partnerId,
            connectedAt: config.connectedAt,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Connection failed";
          const existing = getStoredConfig(deps.env, deps.store);
          deps.store.saveConfig({
            backendBaseUrl: existing.backendBaseUrl,
            lastConnectionError: message,
          });
          return errorResponse(502, message);
        }
      }

      if (request.method === "POST" && url.pathname === "/api/register-webhook") {
        try {
          const body = await parseJsonBody<RegisterBody>(request);
          const config = getStoredConfig(deps.env, deps.store);

          if (!config.partnerSecretKey) {
            return errorResponse(400, "Connect a partner account before registering a webhook");
          }

          const webhookUrl =
            body.webhookUrl?.trim() || `${resolvePublicBaseUrl(deps.env, url)}/webhook`;

          const response = await fetchImpl(`${config.backendBaseUrl}/partners/webhooks`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${config.partnerSecretKey}`,
            },
            body: JSON.stringify({
              url: webhookUrl,
            }),
          });

          const payload = (await response.json().catch(() => null)) as
            | { webhookSecret?: string; error?: { message?: string } }
            | null;

          if (!response.ok || !payload?.webhookSecret) {
            return errorResponse(
              response.status || 502,
              parseBackendMessage(payload, "Webhook registration failed")
            );
          }

          deps.store.saveConfig({
            backendBaseUrl: config.backendBaseUrl,
            partnerSecretKey: config.partnerSecretKey,
            partnerToken: config.partnerToken,
            partnerId: config.partnerId,
            connectedAt: config.connectedAt,
            lastConnectionError: null,
            webhookSecret: payload.webhookSecret,
            registeredWebhookUrl: webhookUrl,
          });

          return json({
            registered: true,
            webhookUrl,
            webhookSecretPreview: maskSecret(payload.webhookSecret),
          });
        } catch (error) {
          return errorResponse(
            500,
            error instanceof Error ? error.message : "Webhook registration failed"
          );
        }
      }

      if (request.method === "POST" && url.pathname === "/api/verify-attestation") {
        const body = await parseJsonBody<VerifyBody>(request).catch(() => null);
        const attestationUid = body?.attestationUid?.trim();

        try {
          if (!attestationUid) {
            return errorResponse(400, "attestationUid is required");
          }

          const config = getStoredConfig(deps.env, deps.store);
          if (!config.partnerSecretKey) {
            return errorResponse(400, "Connect a partner account before verifying an attestation");
          }

          const client = createPartnerClient(config, fetchImpl);
          const result = (await client.verifyPerk(attestationUid)) as PartnerVerificationResult;

          const entry: AttestationVerificationRecord = {
            id: createId("verify"),
            attestationUid,
            ok: true,
            response: result,
            errorMessage: null,
            requestedAt: now().toISOString(),
          };
          deps.store.recordVerification(entry);

          return json({
            verified: true,
            result,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Verification failed";

          deps.store.recordVerification({
            id: createId("verify"),
            attestationUid: attestationUid ?? "unknown",
            ok: false,
            response: null,
            errorMessage: message,
            requestedAt: now().toISOString(),
          });

          return errorResponse(502, message);
        }
      }

      if (request.method === "POST" && url.pathname === "/api/transfer") {
        if (!transferSender) {
          return errorResponse(
            503,
            "Configure DEMO_RPC_URL, DEMO_WALLET_A_KEY, DEMO_WALLET_B_KEY, DEMO_TOKEN_ADDRESS to enable transfers"
          );
        }

        try {
          const body = await parseJsonBody<TransferBody>(request);
          const direction = body.direction;
          if (direction !== "revoke" && direction !== "reactivate") {
            return errorResponse(400, "direction must be 'revoke' or 'reactivate'");
          }

          const amount = BigInt(body.amount || "10000000000000000000");
          const result = await transferSender.send(direction, amount);

          const record: SimulationRunRecord = {
            id: createId("tx"),
            request: { direction, amount: amount.toString(), ...result },
            ok: true,
            statusCode: 200,
            response: result,
            errorMessage: null,
            requestedAt: now().toISOString(),
            corrChain: String(transferSender.chainId),
            corrToken: transferSender.tokenAddress.toLowerCase(),
            corrFrom: result.from.toLowerCase(),
            corrTo: result.to.toLowerCase(),
            matchedInboxId: null,
            matchedAt: null,
          };
          deps.store.recordSimulation(record);

          return json({ sent: true, ...result });
        } catch (error) {
          const rawMessage = error instanceof Error ? error.message : "Transfer failed";
          console.error("Transfer error:", rawMessage);
          const message = rawMessage.includes("0xe450d38c")
            ? "error: insufficient token balance"
            : rawMessage;
          deps.store.recordSimulation({
            id: createId("tx"),
            request: null,
            ok: false,
            statusCode: 500,
            response: null,
            errorMessage: message,
            requestedAt: now().toISOString(),
            corrChain: null,
            corrToken: null,
            corrFrom: null,
            corrTo: null,
            matchedInboxId: null,
            matchedAt: null,
          });
          return errorResponse(500, message);
        }
      }

      if (request.method === "POST" && url.pathname === "/webhook") {
        const rawBody = await request.text();
        const config = getStoredConfig(deps.env, deps.store);
        const headers = Object.fromEntries(request.headers.entries());
        const receivedAt = now().toISOString();

        if (!config.webhookSecret) {
          deps.store.recordWebhookInbox({
            headers,
            rawBody,
            verificationStatus: "invalid",
            verificationReason: "webhook_secret_missing",
            receivedAt,
            applyStatus: "rejected",
          });
          return errorResponse(
            503,
            "Webhook receiver is not configured yet. Register the webhook first to store the signing secret."
          );
        }

        const signature = request.headers.get("x-xperx-signature") ?? "";
        const verification = await verifyWebhookSignature(
          rawBody,
          signature,
          config.webhookSecret,
          {
            now: Math.floor(now().getTime() / 1000),
          }
        );

        if (!verification.isValid) {
          deps.store.recordWebhookInbox({
            headers,
            rawBody,
            verificationStatus: "invalid",
            verificationReason: verification.reason ?? "signature_mismatch",
            receivedAt,
            applyStatus: "rejected",
          });
          return errorResponse(400, "Invalid webhook signature", {
            reason: verification.reason,
          });
        }

        const client = createPartnerClient(config, fetchImpl);
        let event: PerkWebhookEnvelope;

        try {
          event = await client.constructWebhookEvent({
            rawBody,
            headers: request.headers,
            now: Math.floor(now().getTime() / 1000),
          });
        } catch (error) {
          deps.store.recordWebhookInbox({
            headers,
            rawBody,
            verificationStatus: "valid",
            verificationReason: "invalid_payload",
            receivedAt,
            processedAt: now().toISOString(),
            applyStatus: "rejected",
          });
          return errorResponse(
            400,
            error instanceof Error ? error.message : "Invalid webhook payload"
          );
        }

        const current = deps.store.getProjection(
          event.data.subject.userId,
          event.data.perk.id
        );
        const next = client.applyWebhookEvent(current, event);
        const applied = next !== current;

        if (applied) {
          deps.store.saveProjection(next, event);
        }

        const projectionKey = buildProjectionKey(
          event.data.subject.userId,
          event.data.perk.id
        );

        const inboxId = deps.store.recordWebhookInbox({
          webhookEventId: event.id,
          eventType: event.type,
          apiVersion: event.apiVersion,
          headers,
          rawBody,
          verificationStatus: "valid",
          receivedAt,
          processedAt: now().toISOString(),
          applyStatus: applied ? "applied" : "ignored",
          projectionKey,
          parsedPayload: event,
        });

        const webhookChain = String(event.data.perk.chain).toLowerCase();
        const webhookToken = event.data.perk.tokenAddress.toLowerCase();
        const webhookWallet = event.data.subject.walletAddress.toLowerCase();
        const unmatched = deps.store.findUnmatchedSimulations();
        const match = unmatched.find(
          (sim) =>
            sim.corrChain === webhookChain &&
            sim.corrToken === webhookToken &&
            (sim.corrFrom === webhookWallet || sim.corrTo === webhookWallet)
        );
        if (match) {
          deps.store.matchSimulationToWebhook(match.id, inboxId, now().toISOString());
        }

        return json({
          received: true,
          applied,
        });
      }

      if (request.method === "GET" && url.pathname === "/health") {
        return json({
          status: "ok",
          timestamp: now().toISOString(),
        });
      }

      return errorResponse(404, "Not found");
    },
  };
}
