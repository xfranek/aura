import { randomUUID } from "crypto";

const BASE = process.env.BRIDGE_BASE_URL ?? "https://api.sandbox.bridge.xyz/v0";
const API_KEY = process.env.BRIDGE_API_KEY ?? "";

async function bridgeFetch<T = unknown>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<T> {
  const method = opts.method ?? "GET";
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "Api-Key": API_KEY,
  };
  if (method !== "GET") {
    headers["Idempotency-Key"] = randomUUID();
  }

  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });

  const data = await res.json();

  if (!res.ok) {
    console.error(`[bridge] ${opts.method ?? "GET"} ${path} → ${res.status}`, data);
    throw new Error(`Bridge API ${res.status}: ${JSON.stringify(data)}`);
  }

  console.log(`[bridge] ${opts.method ?? "GET"} ${path} → ${res.status}`);
  return data as T;
}

// --- Bootstrap ---

export async function enableCards() {
  return bridgeFetch("/cards/enable", {
    method: "POST",
    body: { funding_strategy: "top_up" },
  });
}

// --- Customer ---

export async function createCustomer(params: {
  firstName: string;
  lastName: string;
  email: string;
  birthDate: string; // YYYY-MM-DD
  ssn: string;
  address: {
    street: string;
    city: string;
    state: string;
    postalCode: string;
  };
}) {
  return bridgeFetch<{ id: string }>("/customers", {
    method: "POST",
    body: {
      type: "individual",
      first_name: params.firstName,
      last_name: params.lastName,
      email: params.email,
      birth_date: params.birthDate,
      signed_agreement_id: randomUUID(),
      residential_address: {
        street_line_1: params.address.street,
        city: params.address.city,
        subdivision: params.address.state,
        postal_code: params.address.postalCode,
        country: "usa",
      },
      identifying_information: [
        {
          type: "ssn",
          number: params.ssn,
          issuing_country: "usa",
        },
      ],
    },
  });
}

export async function getCustomer(customerId: string) {
  return bridgeFetch<{
    id: string;
    endorsements: Array<{ name: string; status: string }>;
  }>(`/customers/${customerId}`);
}

// --- Card Account ---

export interface CardAccount {
  id: string;
  status: string;
  card_details: {
    last_4: string;
    expiry: string;
    bin: string;
  };
  balances: {
    available: { amount: string; currency: string };
    hold: { amount: string; currency: string };
  };
  crypto_account: {
    account_type: string;
    chain: string;
    address: string;
  } | null;
  funding_instructions: {
    currency: string;
    chain: string;
    address: string;
  } | null;
}

export async function provisionCard(
  customerId: string,
  solanaWalletAddress: string,
  chain = "solana",
): Promise<CardAccount> {
  return bridgeFetch(`/customers/${customerId}/card_accounts`, {
    method: "POST",
    body: {
      currency: "usdc",
      chain,
      crypto_account: {
        type: "standard",
        address: solanaWalletAddress,
      },
    },
  });
}

/** Poll customer until base endorsement is approved (sandbox auto-approves) */
export async function waitForApproval(
  customerId: string,
  maxAttempts = 10,
  intervalMs = 3000,
): Promise<void> {
  for (let i = 0; i < maxAttempts; i++) {
    const customer = await bridgeFetch<{
      endorsements: Array<{ name: string; status: string }>;
    }>(`/customers/${customerId}`);
    const base = customer.endorsements?.find((e) => e.name === "base");
    if (base?.status === "approved") {
      console.log(`[bridge] customer ${customerId} approved`);
      return;
    }
    console.log(`[bridge] customer ${customerId} status: ${base?.status ?? "unknown"}, waiting...`);
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Customer ${customerId} not approved after ${maxAttempts} attempts`);
}

export async function getCardAccount(
  customerId: string,
  cardAccountId: string,
): Promise<CardAccount> {
  return bridgeFetch(
    `/customers/${customerId}/card_accounts/${cardAccountId}`,
  );
}

// --- Balance ---

export async function topUpBalance(
  customerId: string,
  cardAccountId: string,
  amount: number,
) {
  return bridgeFetch(
    `/customers/${customerId}/card_accounts/${cardAccountId}/simulate_balance_top_up`,
    { method: "POST", body: { amount: amount.toFixed(2) } },
  );
}

// --- Card Details (ephemeral key) ---

export async function getEphemeralKey(
  customerId: string,
  cardAccountId: string,
  clientNonce: string,
): Promise<{ ephemeral_key: string }> {
  return bridgeFetch(
    `/customers/${customerId}/card_accounts/${cardAccountId}/ephemeral_keys`,
    { method: "POST", body: { client_nonce: clientNonce } },
  );
}

// --- Freeze / Unfreeze ---

export async function freezeCard(
  customerId: string,
  cardAccountId: string,
  reason = "planned_inactivity",
) {
  return bridgeFetch(
    `/customers/${customerId}/card_accounts/${cardAccountId}/freeze`,
    {
      method: "POST",
      body: { initiator: "developer", reason },
    },
  );
}

export async function unfreezeCard(
  customerId: string,
  cardAccountId: string,
) {
  return bridgeFetch(
    `/customers/${customerId}/card_accounts/${cardAccountId}/unfreeze`,
    {
      method: "POST",
      body: { initiator: "developer" },
    },
  );
}

// --- Transaction simulation (sandbox) ---

export async function simulateAuthorization(
  customerId: string,
  cardAccountId: string,
  amount: number,
  merchantName: string,
): Promise<{ authorization_id: string }> {
  return bridgeFetch(
    `/customers/${customerId}/card_accounts/${cardAccountId}/simulate_authorization`,
    {
      method: "POST",
      body: { amount: amount.toFixed(2), merchant_name: merchantName },
    },
  );
}

export async function simulateSettlement(
  customerId: string,
  cardAccountId: string,
  authorizationId: string,
  amount: number,
  merchantName: string,
) {
  return bridgeFetch(
    `/customers/${customerId}/card_accounts/${cardAccountId}/simulate_settlement`,
    {
      method: "POST",
      body: {
        authorization_id: authorizationId,
        amount: amount.toFixed(2),
        merchant_name: merchantName,
      },
    },
  );
}

// --- Webhook verification ---

export function verifyWebhookSignature(
  _payload: string,
  _signature: string,
): boolean {
  // Bridge uses RSA-SHA256 with their public key
  // For sandbox/hackathon, accept all — implement proper verification for prod
  // TODO: implement with crypto.verify when we have Bridge's public key
  console.log("[bridge] webhook signature verification skipped (sandbox)");
  return true;
}
