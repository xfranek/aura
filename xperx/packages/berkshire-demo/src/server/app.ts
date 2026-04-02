import {
  CastarXPerxClient,
  type ScanResult,
} from "@xperx/castar-sdk";
import {
  XPerxPartnerClient,
  type PartnerVerificationResult,
  type PerkWebhookEnvelope,
  type VerificationSession,
} from "@xperx/partner-sdk";
import { SiweMessage } from "siwe";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  parseAbi,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { BerkshireDemoEnv } from "./config";
import { BerkshireDemoStore } from "./store";
import type { BerkshireDemoTransferRecord } from "../demo-contract";

const transferAbi = parseAbi([
  "function transfer(address to, uint256 amount) returns (bool)",
]);

interface BerkshireDemoRuntime {
  partnerSecretKey: string | null;
  webhookSecret: string | null;
}

interface AppDependencies {
  env: BerkshireDemoEnv;
  store: BerkshireDemoStore;
  fetchImpl?: typeof fetch;
}

interface TransferBody {
  direction?: "revoke" | "reactivate";
  amount?: string;
}

function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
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

function parseBackendMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return fallback;
  const error = (payload as { error?: { message?: string } }).error;
  return error?.message ?? fallback;
}

async function parseJsonBody<T>(request: Request): Promise<T> {
  const body = (await request.json().catch(() => null)) as T | null;
  if (!body) {
    throw new Error("Malformed JSON body");
  }
  return body;
}

async function waitFor<T>(
  predicate: () => T | null | Promise<T | null>,
  options: { timeoutMs?: number; intervalMs?: number } = {}
): Promise<T | null> {
  const timeoutMs = options.timeoutMs ?? 20_000;
  const intervalMs = options.intervalMs ?? 300;
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const result = await predicate();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  return null;
}

async function authenticatePartner(
  fetchImpl: typeof fetch,
  baseUrl: string,
  apiKey: string
): Promise<{ partnerId: string }> {
  const response = await fetchImpl(`${baseUrl}/auth/partner`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ apiKey }),
  });

  const payload = (await response.json().catch(() => null)) as
    | { partnerId?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !payload?.partnerId) {
    throw new Error(
      parseBackendMessage(payload, `Partner authentication failed with ${response.status}`)
    );
  }

  return { partnerId: payload.partnerId };
}

function createPartnerClient(
  runtime: BerkshireDemoRuntime,
  env: BerkshireDemoEnv,
  fetchImpl: typeof fetch
): XPerxPartnerClient {
  if (!runtime.partnerSecretKey) {
    throw new Error("Berkshire demo partner secret key is not configured");
  }

  return new XPerxPartnerClient({
    apiKey: runtime.partnerSecretKey,
    webhookSecret: runtime.webhookSecret ?? "",
    baseUrl: env.backendBaseUrl,
    fetch: fetchImpl,
  });
}

async function registerWebhook(
  fetchImpl: typeof fetch,
  env: BerkshireDemoEnv,
  runtime: BerkshireDemoRuntime
): Promise<{ webhookUrl: string; webhookSecret: string }> {
  if (!runtime.partnerSecretKey) {
    throw new Error("Berkshire demo partner secret key is not configured");
  }

  const webhookUrl = `${env.webhookBaseUrl}/webhook`;
  const response = await fetchImpl(`${env.backendBaseUrl}/partners/webhooks`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${runtime.partnerSecretKey}`,
    },
    body: JSON.stringify({ url: webhookUrl }),
  });

  const payload = (await response.json().catch(() => null)) as
    | { webhookSecret?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !payload?.webhookSecret) {
    throw new Error(
      parseBackendMessage(payload, `Webhook registration failed with ${response.status}`)
    );
  }

  runtime.webhookSecret = payload.webhookSecret;
  return {
    webhookUrl,
    webhookSecret: payload.webhookSecret,
  };
}

async function authenticateMockUser(
  fetchImpl: typeof fetch,
  env: BerkshireDemoEnv
): Promise<{ token: string; userId: string }> {
  if (!env.walletAKey) {
    throw new Error("Mock Castar wallet key is not configured");
  }

  const account = privateKeyToAccount(env.walletAKey);

  const nonceResponse = await fetchImpl(`${env.backendBaseUrl}/auth/nonce`);
  const noncePayload = (await nonceResponse.json().catch(() => null)) as
    | { nonce?: string }
    | null;
  if (!nonceResponse.ok || !noncePayload?.nonce) {
    throw new Error("Failed to create SIWE nonce");
  }

  const message = new SiweMessage({
    domain: new URL(env.publicBaseUrl).host,
    address: account.address,
    statement: "Sign in to the Castar Berkshire shareholder demo",
    uri: env.publicBaseUrl,
    version: "1",
    chainId: env.chainId,
    nonce: noncePayload.nonce,
    issuedAt: new Date().toISOString(),
  });

  const prepared = message.prepareMessage();
  const signature = await account.signMessage({ message: prepared });

  const response = await fetchImpl(`${env.backendBaseUrl}/auth/siwe`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: prepared,
      signature,
    }),
  });

  const payload = (await response.json().catch(() => null)) as
    | { token?: string; userId?: string; error?: { message?: string } }
    | null;

  if (!response.ok || !payload?.token || !payload.userId) {
    throw new Error(parseBackendMessage(payload, "Mock user authentication failed"));
  }

  return {
    token: payload.token,
    userId: payload.userId,
  };
}

function createTransferClients(env: BerkshireDemoEnv) {
  if (!env.walletAKey || !env.walletBKey || !env.tokenAddress) {
    return null;
  }

  const chain = defineChain({
    id: env.chainId,
    name: "INK Sepolia Local Demo",
    nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
    rpcUrls: { default: { http: [env.backendBaseUrl.replace("/v1", "")] } },
  });

  const transport = http(process.env.DEMO_RPC_URL ?? process.env.RPC_URL ?? "http://127.0.0.1:8545");
  const accountA = privateKeyToAccount(env.walletAKey);
  const accountB = privateKeyToAccount(env.walletBKey);

  return {
    accountA,
    accountB,
    tokenAddress: env.tokenAddress,
    walletA: createWalletClient({ account: accountA, chain, transport }),
    walletB: createWalletClient({ account: accountB, chain, transport }),
    publicClient: createPublicClient({ chain, transport }),
  };
}

async function ensurePartnerReady(
  env: BerkshireDemoEnv,
  store: BerkshireDemoStore,
  runtime: BerkshireDemoRuntime,
  fetchImpl: typeof fetch
) {
  if (!runtime.partnerSecretKey) {
    throw new Error("Berkshire demo seeded partner secret key is not configured");
  }

  const { partnerId } = await authenticatePartner(
    fetchImpl,
    env.backendBaseUrl,
    runtime.partnerSecretKey
  );
  const webhook = await registerWebhook(fetchImpl, env, runtime);

  store.setConnection({
    connected: true,
    partnerId,
    webhookUrl: webhook.webhookUrl,
    webhookSecretConfigured: true,
    lastError: null,
  });
}

async function fetchBerkshirePerkId(
  fetchImpl: typeof fetch,
  env: BerkshireDemoEnv,
  runtime: BerkshireDemoRuntime
): Promise<string> {
  if (!runtime.partnerSecretKey) {
    throw new Error("Berkshire demo partner secret key is not configured");
  }

  const response = await fetchImpl(
    `${env.backendBaseUrl}/perks?chain=${env.chainId}&tokenSymbol=xBRK.Bx`,
    {
      headers: {
        Authorization: `Bearer ${runtime.partnerSecretKey}`,
      },
    }
  );

  const payload = (await response.json().catch(() => null)) as
    | { perks?: Array<{ id?: string; partnerId?: string }> }
    | { error?: { message?: string } }
    | null;

  if (!response.ok) {
    throw new Error(
      parseBackendMessage(payload, `Failed to load Berkshire perk (${response.status})`)
    );
  }

  const perk = payload && "perks" in payload ? payload.perks?.[0] : null;
  if (!perk?.id) {
    throw new Error("Berkshire perk configuration is missing");
  }

  return perk.id;
}

async function waitForSessionResult(
  client: XPerxPartnerClient,
  sessionId: string
): Promise<VerificationSession> {
  const session = await waitFor(async () => {
    const next = await client.getVerificationSession(sessionId);
    if (["verified", "failed", "expired"].includes(next.status)) {
      return next;
    }
    return null;
  });

  if (!session) {
    throw new Error("Verification session did not settle before timeout");
  }

  return session;
}

async function waitForWebhookEvent(
  store: BerkshireDemoStore,
  eventType: PerkWebhookEnvelope["type"],
  initialCount: number
) {
  const result = await waitFor(() => {
    const state = store.snapshot();
    if (state.webhookInbox.length <= initialCount) {
      return null;
    }

    return state.webhookInbox.find((entry) => entry.event.type === eventType) ?? null;
  });

  if (!result) {
    throw new Error(`Timed out waiting for ${eventType} webhook`);
  }

  return result;
}

async function verifyAttestation(
  client: XPerxPartnerClient,
  attestationUid: string
): Promise<PartnerVerificationResult> {
  return client.verifyPerk(attestationUid);
}

export function createApp({ env, store, fetchImpl = fetch }: AppDependencies) {
  const runtime: BerkshireDemoRuntime = {
    partnerSecretKey: env.seededPartnerSecretKey,
    webhookSecret: null,
  };
  const transferClients = createTransferClients(env);
  const castarClient = new CastarXPerxClient({
    baseUrl: env.backendBaseUrl,
    fetch: fetchImpl,
  });

  return {
    fetch: async (request: Request): Promise<Response> => {
      const url = new URL(request.url);

      if (request.method === "GET" && url.pathname === "/health") {
        return json({
          status: "ok",
          timestamp: new Date().toISOString(),
        });
      }

      if (request.method === "GET" && url.pathname === "/api/state") {
        return json(store.snapshot());
      }

      if (request.method === "POST" && url.pathname === "/api/demo/reset") {
        store.clearFlow();
        store.setConnection({
          lastError: null,
        });
        return json(store.snapshot());
      }

      if (request.method === "POST" && url.pathname === "/api/demo/bootstrap") {
        try {
          await ensurePartnerReady(env, store, runtime, fetchImpl);
          return json(store.snapshot());
        } catch (error) {
          const message = error instanceof Error ? error.message : "Bootstrap failed";
          store.setConnection({
            connected: false,
            lastError: message,
          });
          return errorResponse(502, message);
        }
      }

      if (request.method === "POST" && url.pathname === "/api/demo/start") {
        try {
          store.clearTransientFlow();
          await ensurePartnerReady(env, store, runtime, fetchImpl);
          const perkId = await fetchBerkshirePerkId(fetchImpl, env, runtime);
          const client = createPartnerClient(runtime, env, fetchImpl);
          const session = await client.createVerificationSession({
            perkId,
            metadata: "berkshire-shareholder-pricing-demo",
          });
          store.setSession(session);
          return json(store.snapshot());
        } catch (error) {
          const message = error instanceof Error ? error.message : "Failed to create session";
          store.setConnection({ lastError: message });
          return errorResponse(502, message);
        }
      }

      if (request.method === "POST" && url.pathname === "/api/demo/mock-scan") {
        try {
          const state = store.snapshot();
          const session = state.session;
          if (!session?.qrContent) {
            return errorResponse(400, "Create a verification session before scanning");
          }

          const parsed = CastarXPerxClient.parseQrUrl(session.qrContent);
          if (!parsed) {
            return errorResponse(400, "Session QR content is invalid");
          }

          const initialWebhookCount = store.webhookCount();
          const client = createPartnerClient(runtime, env, fetchImpl);
          const user = await authenticateMockUser(fetchImpl, env);

          const scanResult = await castarClient.submitScan(user.token, parsed.sessionId, {
            nonce: parsed.nonce,
          });
          store.setLastScan(scanResult as ScanResult);

          const settledSession = await waitForSessionResult(client, parsed.sessionId);
          store.setSession(settledSession);

          if (settledSession.status === "verified" && settledSession.verification) {
            const verification = await verifyAttestation(
              client,
              settledSession.verification.attestationUID
            );
            store.setLastVerification(verification);
            await waitForWebhookEvent(store, "perk.activated", initialWebhookCount);
          }

          return json(store.snapshot());
        } catch (error) {
          const message = error instanceof Error ? error.message : "Mock scan failed";
          store.setConnection({ lastError: message });
          return errorResponse(502, message);
        }
      }

      if (request.method === "POST" && url.pathname === "/api/demo/verify") {
        try {
          const state = store.snapshot();
          const attestationUid =
            state.entitlement?.attestationUid ??
            state.session?.verification?.attestationUID ??
            null;

          if (!attestationUid) {
            return errorResponse(400, "No attestation is available to verify yet");
          }

          const client = createPartnerClient(runtime, env, fetchImpl);
          const result = await verifyAttestation(client, attestationUid);
          store.setLastVerification(result);
          return json(store.snapshot());
        } catch (error) {
          return errorResponse(
            502,
            error instanceof Error ? error.message : "Attestation verification failed"
          );
        }
      }

      if (request.method === "POST" && url.pathname === "/api/demo/transfer") {
        if (!transferClients) {
          return errorResponse(
            503,
            "Transfer simulation requires DEMO_WALLET_A_KEY, DEMO_WALLET_B_KEY, and DEMO_TOKEN_ADDRESS"
          );
        }

        try {
          const body = await parseJsonBody<TransferBody>(request);
          const direction = body.direction;
          if (direction !== "revoke" && direction !== "reactivate") {
            return errorResponse(400, "direction must be 'revoke' or 'reactivate'");
          }

          const amount = BigInt(body.amount ?? "991000000000000000000");
          const sender =
            direction === "revoke" ? transferClients.walletA : transferClients.walletB;
          const recipient =
            direction === "revoke"
              ? transferClients.accountB.address
              : transferClients.accountA.address;
          const expectedEvent =
            direction === "revoke" ? "perk.revoked" : "perk.reactivated";
          const initialWebhookCount = store.webhookCount();

          const hash = await sender.writeContract({
            address: transferClients.tokenAddress,
            abi: transferAbi,
            functionName: "transfer",
            args: [recipient, amount],
          });
          const receipt = await transferClients.publicClient.waitForTransactionReceipt({
            hash,
          });

          const record: BerkshireDemoTransferRecord = {
            direction,
            amount: amount.toString(),
            hash,
            from: sender.account.address.toLowerCase(),
            to: recipient.toLowerCase(),
            blockNumber: Number(receipt.blockNumber),
            status: "confirmed",
            requestedAt: new Date().toISOString(),
            matchedEventId: null,
            errorMessage: null,
          };
          store.recordTransfer(record);

          await waitForWebhookEvent(store, expectedEvent, initialWebhookCount);

          const state = store.snapshot();
          const attestationUid = state.entitlement?.attestationUid;
          if (attestationUid) {
            const client = createPartnerClient(runtime, env, fetchImpl);
            const verification = await verifyAttestation(client, attestationUid);
            store.setLastVerification(verification);
          }

          return json(store.snapshot());
        } catch (error) {
          const message = error instanceof Error ? error.message : "Transfer failed";
          store.recordTransfer({
            direction: "revoke",
            amount: "0",
            hash: null,
            from: null,
            to: null,
            blockNumber: null,
            status: "failed",
            requestedAt: new Date().toISOString(),
            matchedEventId: null,
            errorMessage: message,
          });
          return errorResponse(502, message);
        }
      }

      if (request.method === "POST" && url.pathname === "/webhook") {
        if (!runtime.webhookSecret) {
          return errorResponse(
            503,
            "Webhook secret is not configured yet. Bootstrap the Berkshire demo first."
          );
        }

        const rawBody = await request.text();
        const client = createPartnerClient(runtime, env, fetchImpl);

        try {
          const event = await client.constructWebhookEvent({
            rawBody,
            headers: request.headers,
            now: Math.floor(Date.now() / 1000),
          });
          const receivedAt = new Date().toISOString();
          const current = store.currentEntitlement();
          const next = client.applyWebhookEvent(current, event);
          const applied = next !== current;
          store.recordWebhook(event, applied, receivedAt);

          return json({
            received: true,
            applied,
          });
        } catch (error) {
          return errorResponse(
            400,
            error instanceof Error ? error.message : "Invalid webhook payload"
          );
        }
      }

      return errorResponse(404, "Not found");
    },
  };
}
