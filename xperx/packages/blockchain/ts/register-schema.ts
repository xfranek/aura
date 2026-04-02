import easSdk from "@ethereum-attestation-service/eas-sdk";
const { SchemaRegistry } = easSdk;
import { ethers } from "ethers";
import "dotenv/config";

const SCHEMA =
  "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays";

async function main() {
  const rpcUrl = process.env.RPC_URL || "http://127.0.0.1:8545";
  const privateKey = process.env.PRIVATE_KEY!;
  const registryAddress = process.env.SCHEMA_REGISTRY_ADDRESS!;
  const resolverAddress = process.env.RESOLVER_ADDRESS!;

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const signer = new ethers.Wallet(privateKey, provider);

  console.log(`Registering schema on ${rpcUrl}...`);
  console.log(`  Registry: ${registryAddress}`);
  console.log(`  Resolver: ${resolverAddress}`);

  const registry = new SchemaRegistry(registryAddress);
  registry.connect(signer);

  const tx = await registry.register({
    schema: SCHEMA,
    resolverAddress,
    revocable: true,
  });

  const schemaUID = await tx.wait();
  console.log(`Schema registered! UID: ${schemaUID}`);
}

main().catch(console.error);
