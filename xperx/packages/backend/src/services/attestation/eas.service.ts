import {
  createPublicClient,
  createWalletClient,
  http,
  encodeAbiParameters,
  parseAbiParameters,
  parseAbi,
  decodeEventLog,
  type PublicClient,
  type WalletClient,
  type Chain,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { inkSepolia } from "../../config/chains";

const easAbi = parseAbi([
  "function attest((bytes32 schema, (address recipient, uint64 expirationTime, bool revocable, bytes32 refUID, bytes data, uint256 value) data)) returns (bytes32)",
  "function revoke((bytes32 schema, (bytes32 uid, uint256 value) data))",
  "function getAttestation(bytes32 uid) view returns ((bytes32 uid, bytes32 schema, uint64 time, uint64 expirationTime, uint64 revocationTime, bytes32 refUID, address recipient, address attester, bool revocable, bytes data))",
  "event Attested(address indexed recipient, address indexed attester, bytes32 uid, bytes32 indexed schemaId)",
]);

const resolverAbi = parseAbi([
  "function addSupportedToken(address token)",
  "function setSourceConfig(address token, uint256 perkId, bool useVault, address vault, uint8 balanceMethod)",
]);

const schemaParams = parseAbiParameters(
  "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays"
);

export class EASService {
  private publicClient: PublicClient;
  private walletClient: WalletClient;
  private easAddress: `0x${string}`;
  private resolverAddress?: `0x${string}`;
  private schemaUID: `0x${string}`;
  private account: ReturnType<typeof privateKeyToAccount>;
  private chain: Chain;

  constructor(config: {
    easAddress: `0x${string}`;
    schemaUID: `0x${string}`;
    resolverAddress?: `0x${string}`;
    signerPrivateKey: `0x${string}`;
    rpcUrl: string;
    chain?: Chain;
  }) {
    this.easAddress = config.easAddress;
    this.resolverAddress = config.resolverAddress;
    this.schemaUID = config.schemaUID;
    this.account = privateKeyToAccount(config.signerPrivateKey);
    this.chain = config.chain ?? inkSepolia;

    const transport = http(config.rpcUrl);
    this.publicClient = createPublicClient({ chain: this.chain, transport });
    this.walletClient = createWalletClient({
      account: this.account,
      chain: this.chain,
      transport,
    });
  }

  async createAttestation(params: {
    token: `0x${string}`;
    minBalance: bigint;
    perkId: number;
    wallet: `0x${string}`;
    minHoldDays: number;
    expirationTime?: number;
  }): Promise<{ attestationUID: `0x${string}`; txHash: `0x${string}` }> {
    const data = encodeAbiParameters(schemaParams, [
      params.token,
      params.minBalance,
      BigInt(params.perkId),
      params.wallet,
      BigInt(params.minHoldDays),
    ]);

    const txHash = await this.walletClient.writeContract({
      account: this.account,
      chain: this.chain,
      address: this.easAddress,
      abi: easAbi,
      functionName: "attest",
      args: [
        {
          schema: this.schemaUID,
          data: {
            recipient: params.wallet,
            expirationTime: BigInt(params.expirationTime || 0),
            revocable: true,
            refUID:
              "0x0000000000000000000000000000000000000000000000000000000000000000" as `0x${string}`,
            data,
            value: 0n,
          },
        },
      ],
    });

    const receipt = await this.publicClient.waitForTransactionReceipt({
      hash: txHash,
    });

    // Extract attestation UID from Attested event using proper decoding.
    // uid is NOT indexed, so it's in log.data, not topics.
    let attestationUID: `0x${string}` = txHash;

    for (const log of receipt.logs) {
      try {
        const decoded = decodeEventLog({
          abi: easAbi,
          data: log.data,
          topics: log.topics,
        });
        if (decoded.eventName === "Attested") {
          attestationUID = (decoded.args as { uid: `0x${string}` }).uid;
          break;
        }
      } catch {
        // Not an Attested event, skip
      }
    }

    return { attestationUID, txHash };
  }

  async revokeAttestation(
    attestationUID: `0x${string}`
  ): Promise<`0x${string}`> {
    const txHash = await this.walletClient.writeContract({
      account: this.account,
      chain: this.chain,
      address: this.easAddress,
      abi: easAbi,
      functionName: "revoke",
      args: [
        {
          schema: this.schemaUID,
          data: {
            uid: attestationUID,
            value: 0n,
          },
        },
      ],
    });

    await this.publicClient.waitForTransactionReceipt({ hash: txHash });
    return txHash;
  }

  async getAttestation(uid: `0x${string}`) {
    return this.publicClient.readContract({
      address: this.easAddress,
      abi: easAbi,
      functionName: "getAttestation",
      args: [uid],
    });
  }

  async addSupportedToken(token: `0x${string}`): Promise<`0x${string}`> {
    const resolverAddress = this.requireResolverAddress();
    const txHash = await this.walletClient.writeContract({
      account: this.account,
      chain: this.chain,
      address: resolverAddress,
      abi: resolverAbi,
      functionName: "addSupportedToken",
      args: [token],
    });

    await this.publicClient.waitForTransactionReceipt({ hash: txHash });
    return txHash;
  }

  async configurePerkSource(params: {
    token: `0x${string}`;
    perkId: number;
    eligibilitySource: "wallet" | "wallet_plus_vault";
    vaultAddress?: `0x${string}` | null;
    balanceMethod?: "balanceOf" | "sharesOf";
  }): Promise<`0x${string}`> {
    const resolverAddress = this.requireResolverAddress();
    const txHash = await this.walletClient.writeContract({
      account: this.account,
      chain: this.chain,
      address: resolverAddress,
      abi: resolverAbi,
      functionName: "setSourceConfig",
      args: [
        params.token,
        BigInt(params.perkId),
        params.eligibilitySource === "wallet_plus_vault",
        params.vaultAddress ??
          ("0x0000000000000000000000000000000000000000" as `0x${string}`),
        params.balanceMethod === "sharesOf" ? 1 : 0,
      ],
    });

    await this.publicClient.waitForTransactionReceipt({ hash: txHash });
    return txHash;
  }

  private requireResolverAddress() {
    if (!this.resolverAddress) {
      throw new Error("Resolver address is not configured");
    }
    return this.resolverAddress;
  }
}
