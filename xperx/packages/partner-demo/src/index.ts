import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { createApp } from "./app";
import { loadEnv } from "./config";
import { DemoStore } from "./storage";

const env = loadEnv();
mkdirSync(dirname(env.dbPath), { recursive: true });

const store = new DemoStore(env.dbPath);
const app = createApp({ env, store });

const server = Bun.serve({
  hostname: env.host,
  port: env.port,
  fetch: app.fetch,
});

console.log(`Partner demo running at http://${env.host}:${env.port}`);
console.log(`Landing page: http://localhost:${env.port}/`);
console.log(`Console:      http://localhost:${env.port}/console`);
console.log(`Webhook URL:  ${env.publicBaseUrl ?? `http://localhost:${env.port}`}/webhook`);

function shutdown() {
  store.close();
  server.stop();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
