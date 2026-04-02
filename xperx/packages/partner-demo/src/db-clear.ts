import { resolve } from "node:path";
import { existsSync, rmSync } from "node:fs";

const dbPath = resolve(
  process.cwd(),
  process.env.PARTNER_DEMO_DB_PATH?.trim() || "./data/partner-demo.sqlite"
);

if (existsSync(dbPath)) {
  rmSync(dbPath);
  console.log(`Cleared: ${dbPath}`);
} else {
  console.log(`Nothing to clear: ${dbPath}`);
}
