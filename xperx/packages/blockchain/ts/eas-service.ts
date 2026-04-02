import easSdk from "@ethereum-attestation-service/eas-sdk";
const { EAS, SchemaEncoder } = easSdk;
import { ethers } from "ethers";

const SCHEMA =
  "address token, uint256 minBalance, uint256 perkId, address wallet, uint256 minHoldDays";

export class XPerxEASService {
  private eas: InstanceType<typeof EAS>;
  private schemaEncoder: InstanceType<typeof SchemaEncoder>;
  private schemaUID: string;

  constructor(easAddress: string, schemaUID: string, signer: ethers.Signer) {
    this.eas = new EAS(easAddress);
    this.eas.connect(signer);
    this.schemaUID = schemaUID;
    this.schemaEncoder = new SchemaEncoder(SCHEMA);
  }

  async createAttestation(params: {
    token: string;
    minBalance: bigint;
    perkId: number;
    wallet: string;
    minHoldDays: number;
    expirationTime?: number;
  }): Promise<{ uid: string; txHash: string }> {
    const encodedData = this.schemaEncoder.encodeData([
      { name: "token", value: params.token, type: "address" },
      { name: "minBalance", value: params.minBalance, type: "uint256" },
      { name: "perkId", value: params.perkId, type: "uint256" },
      { name: "wallet", value: params.wallet, type: "address" },
      { name: "minHoldDays", value: params.minHoldDays, type: "uint256" },
    ]);

    const tx = await this.eas.attest({
      schema: this.schemaUID,
      data: {
        recipient: params.wallet,
        expirationTime: BigInt(params.expirationTime || 0),
        revocable: true,
        refUID:
          "0x0000000000000000000000000000000000000000000000000000000000000000",
        data: encodedData,
      },
    });

    const uid = await tx.wait();

    return {
      uid,
      txHash: tx.receipt?.hash ?? "unknown",
    };
  }

  async revokeAttestation(uid: string): Promise<string> {
    const tx = await this.eas.revoke({
      schema: this.schemaUID,
      data: { uid },
    });
    await tx.wait();
    return tx.receipt?.hash ?? "unknown";
  }

  async getAttestation(uid: string) {
    return this.eas.getAttestation(uid);
  }
}
