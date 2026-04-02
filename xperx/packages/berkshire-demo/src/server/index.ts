import { createApp } from "./app";
import { loadEnv } from "./config";
import { BerkshireDemoStore } from "./store";
import { privateKeyToAccount } from "viem/accounts";

const env = loadEnv();
const walletAddress = env.walletAKey
  ? privateKeyToAccount(env.walletAKey).address.toLowerCase()
  : null;
const peerAddress = env.walletBKey
  ? privateKeyToAccount(env.walletBKey).address.toLowerCase()
  : null;

const store = new BerkshireDemoStore(
  env.backendBaseUrl,
  env.chainId,
  walletAddress,
  env.tokenAddress,
  peerAddress
);
const app = createApp({ env, store });

const bunGlobal = globalThis as typeof globalThis & {
  Bun: {
    serve: (options: {
      hostname: string;
      port: number;
      fetch: (request: Request) => Response | Promise<Response>;
    }) => { stop(): void };
  };
};

const server = bunGlobal.Bun.serve({
  hostname: env.host,
  port: env.port,
  fetch: app.fetch,
});

console.log(`Berkshire demo API running at http://${env.host}:${env.port}`);
console.log(`Webhook URL: ${env.publicBaseUrl}/webhook`);

function shutdown() {
  server.stop();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
