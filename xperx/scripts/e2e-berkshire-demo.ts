import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { BerkshireDemoState } from "../packages/berkshire-demo/src/demo-contract";

const ROOT_DIR = resolve(import.meta.dir, "..");
const BLOCKCHAIN_DIR = join(ROOT_DIR, "packages", "blockchain");
const TEMP_DIR = join(ROOT_DIR, ".tmp", "berkshire-e2e");
const POSTGRES_DATA_DIR = join(TEMP_DIR, "postgres");
const POSTGRES_LOG_PATH = join(TEMP_DIR, "postgres.log");
const POSTGRES_PORT = "55432";
const DATABASE_URL = `postgresql://postgres@127.0.0.1:${POSTGRES_PORT}/xperx`;
const LOCAL_RPC = "http://127.0.0.1:18545";
const BACKEND_URL = "http://127.0.0.1:3000";
const BERKSHIRE_URL = "http://127.0.0.1:4100";
const FORK_URL = "https://rpc-gel-sepolia.inkonchain.com";
const PRIVATE_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const WALLET_B_KEY =
  "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d";
const EAS_ADDRESS = "0x4200000000000000000000000000000000000021";
const SCHEMA_REGISTRY_ADDRESS = "0x4200000000000000000000000000000000000020";
const BERKSHIRE_PARTNER_PK =
  "pk_live_berkshiredev0001.111111111111111111111111111111111111111111111111";
const BERKSHIRE_PARTNER_SK =
  "sk_live_berkshiredev0001.222222222222222222222222222222222222222222222222";
const BERKSHIRE_WEBHOOK_SECRET =
  "whsec_berkshiredev000000000000000000000000000000000000000000000000";
const REVOKE_TRANSFER_AMOUNT = "991000000000000000000";
const POSTGRES_BIN_DIR =
  process.env.PG_BIN_DIR ||
  (existsSync("/opt/homebrew/opt/postgresql@16/bin")
    ? "/opt/homebrew/opt/postgresql@16/bin"
    : "/opt/homebrew/Cellar/postgresql@16/16.9/bin");
const INITDB_BIN = join(POSTGRES_BIN_DIR, "initdb");
const PG_CTL_BIN = join(POSTGRES_BIN_DIR, "pg_ctl");
const PSQL_BIN = join(POSTGRES_BIN_DIR, "psql");

function log(step: string, message: string) {
  console.log(`[${step}] ${message}`);
}

function invariant(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function parseEnv(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator === -1) continue;
    env[line.slice(0, separator)] = line.slice(separator + 1);
  }
  return env;
}

function spawnProcess(
  label: string,
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
  } = {}
): ChildProcess {
  const child = spawn(command, args, {
    cwd: options.cwd ?? ROOT_DIR,
    env: options.env ?? process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  child.stdout?.on("data", (chunk) => {
    process.stdout.write(`[${label}] ${chunk}`);
  });
  child.stderr?.on("data", (chunk) => {
    process.stderr.write(`[${label}] ${chunk}`);
  });

  return child;
}

async function runCommand(
  label: string,
  command: string,
  args: string[],
  options: {
    cwd?: string;
    env?: NodeJS.ProcessEnv;
  } = {}
) {
  log(label, `${command} ${args.join(" ")}`);
  await new Promise<void>((resolvePromise, rejectPromise) => {
    const child = spawnProcess(label, command, args, options);
    child.on("error", rejectPromise);
    child.on("exit", (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      rejectPromise(
        new Error(`${command} ${args.join(" ")} exited with status ${code ?? "unknown"}`)
      );
    });
  });
}

async function waitForRpc(url: string, timeoutMs = 30_000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "eth_blockNumber",
          params: [],
          id: 1,
        }),
      });
      if (response.ok) return;
    } catch {}

    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000));
  }

  throw new Error(`Timed out waiting for RPC at ${url}`);
}

async function waitForHttp(url: string, timeoutMs = 60_000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {}

    await new Promise((resolvePromise) => setTimeout(resolvePromise, 1000));
  }

  throw new Error(`Timed out waiting for ${url}`);
}

async function fetchJson<T>(
  url: string,
  init?: RequestInit,
  label?: string
): Promise<T> {
  const response = await fetch(url, init);
  const payload = (await response.json().catch(() => null)) as
    | T
    | { error?: { message?: string } }
    | null;

  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload
        ? payload.error?.message ?? `Request failed with ${response.status}`
        : `Request failed with ${response.status}`;
    throw new Error(label ? `${label}: ${message}` : message);
  }

  return payload as T;
}

function buildBaseEnv(deployEnv: Record<string, string>): NodeJS.ProcessEnv {
  return {
    ...process.env,
    APP_PORT: "3000",
    APP_HOST: "127.0.0.1",
    NODE_ENV: "development",
    DATABASE_URL,
    REDIS_URL: "memory://local",
    CHAIN_ID: "763373",
    RPC_URL: LOCAL_RPC,
    ATTESTATION_SIGNER_PRIVATE_KEY: PRIVATE_KEY,
    JWT_SECRET: "xperx-dev-secret-change-in-production",
    JWT_EXPIRES_IN: "24h",
    BACKEND_WEBHOOK_SECRET: "dev-webhook-secret",
    ACTIVE_CACHE_TTL_SECONDS: "30",
    INACTIVE_CACHE_TTL_SECONDS: "300",
    SWAGGER_ENABLED: "false",
    DISABLE_EMBEDDED_WATCHER: "true",
    SEED_PARTNER_PK:
      "pk_live_dev000000000000000.0000000000000000000000000000000",
    SEED_PARTNER_SK:
      "sk_live_dev000000000000000.0000000000000000000000000000000",
    SEED_WEBHOOK_SECRET:
      "whsec_dev00000000000000000000000000000000000000000000000000000000000000",
    SEED_BERKSHIRE_PARTNER_PK: BERKSHIRE_PARTNER_PK,
    SEED_BERKSHIRE_PARTNER_SK: BERKSHIRE_PARTNER_SK,
    SEED_BERKSHIRE_WEBHOOK_SECRET: BERKSHIRE_WEBHOOK_SECRET,
    LOCAL_MOCK_TOKEN_ADDRESS: deployEnv.MOCK_TOKEN_ADDRESS,
    LOCAL_SCHEMA_UID: deployEnv.SCHEMA_UID,
    LOCAL_RESOLVER_ADDRESS: deployEnv.RESOLVER_ADDRESS,
    LOCAL_VERIFIER_ADDRESS: deployEnv.VERIFIER_ADDRESS,
    PRIVATE_KEY,
    DEMO_RPC_URL: LOCAL_RPC,
    DEMO_WALLET_A_KEY: PRIVATE_KEY,
    DEMO_WALLET_B_KEY: WALLET_B_KEY,
    DEMO_TOKEN_ADDRESS: deployEnv.MOCK_TOKEN_ADDRESS,
    DEMO_CHAIN_ID: "763373",
    XPERX_BACKEND_BASE_URL: `${BACKEND_URL}/v1`,
    BERKSHIRE_DEMO_PORT: "4100",
    BERKSHIRE_DEMO_HOST: "127.0.0.1",
    BERKSHIRE_DEMO_PUBLIC_BASE_URL: BERKSHIRE_URL,
    BERKSHIRE_DEMO_WEBHOOK_BASE_URL: BERKSHIRE_URL,
    BERKSHIRE_DEMO_SEEDED_PARTNER_SECRET_KEY: BERKSHIRE_PARTNER_SK,
  };
}

async function startLocalPostgres() {
  await rm(POSTGRES_DATA_DIR, { recursive: true, force: true });
  await mkdir(POSTGRES_DATA_DIR, { recursive: true });

  await runCommand("initdb", INITDB_BIN, [
    "-D",
    POSTGRES_DATA_DIR,
    "-A",
    "trust",
    "-U",
    "postgres",
  ]);
  await runCommand("pg_ctl", PG_CTL_BIN, [
    "-D",
    POSTGRES_DATA_DIR,
    "-l",
    POSTGRES_LOG_PATH,
    "-o",
    `-p ${POSTGRES_PORT} -h 127.0.0.1`,
    "-w",
    "start",
  ]);
  await runCommand("psql", PSQL_BIN, [
    "-h",
    "127.0.0.1",
    "-p",
    POSTGRES_PORT,
    "-U",
    "postgres",
    "-d",
    "postgres",
    "-c",
    "CREATE DATABASE xperx;",
  ]);
}

async function stopLocalPostgres() {
  if (!existsSync(POSTGRES_DATA_DIR)) return;

  try {
    await runCommand("pg_ctl", PG_CTL_BIN, [
      "-D",
      POSTGRES_DATA_DIR,
      "-m",
      "immediate",
      "stop",
    ]);
  } catch {}
}

async function cleanup(processes: ChildProcess[]) {
  for (const child of processes.reverse()) {
    if (!child.killed) {
      child.kill("SIGTERM");
    }
  }

  await stopLocalPostgres();
  await rm(TEMP_DIR, { recursive: true, force: true });
}

async function main() {
  const longRunning: ChildProcess[] = [];

  process.on("SIGINT", async () => {
    await cleanup(longRunning);
    process.exit(1);
  });
  process.on("SIGTERM", async () => {
    await cleanup(longRunning);
    process.exit(1);
  });

  try {
    await mkdir(TEMP_DIR, { recursive: true });

    log("1/8", "Starting Anvil fork");
    const anvil = spawnProcess("anvil", "anvil", [
      "--fork-url",
      FORK_URL,
      "--chain-id",
      "763373",
      "--port",
      "18545",
      "--silent",
    ]);
    longRunning.push(anvil);
    await waitForRpc(LOCAL_RPC);

    log("2/8", "Deploying xPerx contracts");
    await runCommand(
      "forge",
      "forge",
      [
        "script",
        "script/Deploy.s.sol:DeployScript",
        "--rpc-url",
        LOCAL_RPC,
        "--private-key",
        PRIVATE_KEY,
        "--broadcast",
        "--silent",
      ],
      {
        cwd: BLOCKCHAIN_DIR,
        env: {
          ...process.env,
          EAS_ADDRESS,
          SCHEMA_REGISTRY_ADDRESS,
          PRIVATE_KEY,
        },
      }
    );

    const deployEnv = parseEnv(
      await readFile(join(BLOCKCHAIN_DIR, ".env.deploy"), "utf8")
    );
    invariant(deployEnv.MOCK_TOKEN_ADDRESS, "Deployment did not produce MOCK_TOKEN_ADDRESS");
    invariant(deployEnv.SCHEMA_UID, "Deployment did not produce SCHEMA_UID");
    invariant(deployEnv.RESOLVER_ADDRESS, "Deployment did not produce RESOLVER_ADDRESS");
    invariant(deployEnv.VERIFIER_ADDRESS, "Deployment did not produce VERIFIER_ADDRESS");

    const baseEnv = buildBaseEnv(deployEnv);

    log("3/8", "Starting local Postgres");
    await startLocalPostgres();

    log("4/8", "Running migrations and seed");
    await runCommand("migrate", "bun", ["run", "--cwd", "packages/backend", "db:migrate"], {
      cwd: ROOT_DIR,
      env: baseEnv,
    });
    await runCommand("seed", "bun", ["run", "--cwd", "packages/backend", "db:seed"], {
      cwd: ROOT_DIR,
      env: baseEnv,
    });

    log("5/8", "Starting backend and watcher");
    const backend = spawnProcess(
      "backend",
      "bun",
      ["run", "--cwd", "packages/backend", "start"],
      {
        cwd: ROOT_DIR,
        env: baseEnv,
      }
    );
    longRunning.push(backend);
    const watcher = spawnProcess(
      "watcher",
      "bun",
      ["run", "--cwd", "packages/backend", "watcher"],
      {
        cwd: ROOT_DIR,
        env: baseEnv,
      }
    );
    longRunning.push(watcher);
    await waitForHttp(`${BACKEND_URL}/health`);

    log("6/8", "Starting Berkshire partner server");
    const berkshire = spawnProcess(
      "berkshire",
      "bun",
      ["run", "--cwd", "packages/berkshire-demo", "server"],
      {
        cwd: ROOT_DIR,
        env: baseEnv,
      }
    );
    longRunning.push(berkshire);
    await waitForHttp(`${BERKSHIRE_URL}/health`);

    log("7/8", "Driving the Berkshire xPerx flow");
    const bootstrapState = await fetchJson<BerkshireDemoState>(
      `${BERKSHIRE_URL}/api/demo/bootstrap`,
      { method: "POST" },
      "bootstrap"
    );
    invariant(bootstrapState.connection.connected, "Partner bootstrap did not connect");
    invariant(
      bootstrapState.connection.webhookSecretConfigured,
      "Partner bootstrap did not register a webhook secret"
    );

    const sessionState = await fetchJson<BerkshireDemoState>(
      `${BERKSHIRE_URL}/api/demo/start`,
      { method: "POST" },
      "start session"
    );
    invariant(sessionState.session?.qrContent, "QR session was not created through the partner SDK");

    const claimedState = await fetchJson<BerkshireDemoState>(
      `${BERKSHIRE_URL}/api/demo/mock-scan`,
      { method: "POST" },
      "mock scan"
    );
    invariant(claimedState.session?.status === "verified", "Session did not verify");
    invariant(claimedState.session.verification?.attestationUID, "Attestation UID missing");
    invariant(claimedState.lastVerification?.valid, "Partner verification was not valid");
    invariant(claimedState.entitlement?.status === "active", "Benefit was not activated");
    invariant(
      claimedState.webhookInbox.some((entry) => entry.event.type === "perk.activated"),
      "Activation webhook was not received"
    );

    const revokedState = await fetchJson<BerkshireDemoState>(
      `${BERKSHIRE_URL}/api/demo/transfer`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: "revoke",
          amount: REVOKE_TRANSFER_AMOUNT,
        }),
      },
      "revoke transfer"
    );
    invariant(revokedState.entitlement?.status === "inactive", "Benefit was not revoked");
    invariant(
      revokedState.webhookInbox.some((entry) => entry.event.type === "perk.revoked"),
      "Revocation webhook was not received"
    );
    invariant(
      revokedState.lastVerification?.status === "revoked" ||
        revokedState.lastVerification?.status === "insufficient_balance",
      "Partner verification did not reflect revocation"
    );

    const reactivatedState = await fetchJson<BerkshireDemoState>(
      `${BERKSHIRE_URL}/api/demo/transfer`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction: "reactivate",
          amount: REVOKE_TRANSFER_AMOUNT,
        }),
      },
      "reactivate transfer"
    );
    invariant(
      reactivatedState.entitlement?.status === "active",
      "Benefit was not reactivated"
    );
    invariant(
      reactivatedState.webhookInbox.some((entry) => entry.event.type === "perk.reactivated"),
      "Reactivation webhook was not received"
    );
    invariant(
      reactivatedState.lastVerification?.valid,
      "Partner verification did not recover after reactivation"
    );

    log("8/8", "E2E flow passed");
    console.log("");
    console.log("Berkshire xPerx demo E2E passed:");
    console.log(`- Attestation UID: ${claimedState.session.verification.attestationUID}`);
    console.log(`- Final entitlement: ${reactivatedState.entitlement?.status}`);

    await cleanup(longRunning);
  } catch (error) {
    console.error("");
    console.error("Berkshire xPerx demo E2E failed.");
    console.error(error instanceof Error ? error.message : error);
    await cleanup(longRunning);
    process.exit(1);
  }
}

void main();
