import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  sendAndConfirmTransaction,
  clusterApiUrl,
  SystemProgram,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  getOrCreateAssociatedTokenAccount,
  getAssociatedTokenAddressSync,
  createApproveInstruction,
  createTransferInstruction,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
// @ts-ignore — bs58 has no type declarations
import bs58 from "bs58";
// @ts-ignore
import BN from "bn.js";

const USDC_DECIMALS = 6;

const BRIDGE_PROGRAM_ID = new PublicKey(
  "cardWArqhdV5jeRXXjUti7cHAa4mj41Nj3Apc6RPZH2",
);
const BRIDGE_MERCHANT_ID = new BN(1);

let _connection: Connection | null = null;
let _funder: Keypair | null = null;
let _usdcMint: PublicKey | null = null;

function getConnection(): Connection {
  if (!_connection) {
    _connection = new Connection(clusterApiUrl("devnet"), "confirmed");
  }
  return _connection;
}

/** Backend funder wallet — holds SOL for gas and USDC to distribute */
function getFunder(): Keypair {
  if (!_funder) {
    _funder = Keypair.fromSecretKey(
      bs58.decode(process.env.SOLANA_PRIVATE_KEY!),
    );
  }
  return _funder;
}

function getUsdcMint(): PublicKey {
  if (!_usdcMint) {
    _usdcMint = new PublicKey(process.env.SOLANA_USDC_MINT!);
  }
  return _usdcMint;
}

// --- Keypair helpers ---

export function generateSolanaKeypair(): { publicKey: string; secretKey: string } {
  const kp = Keypair.generate();
  return {
    publicKey: kp.publicKey.toBase58(),
    secretKey: bs58.encode(kp.secretKey),
  };
}

function keypairFromSecret(secret: string): Keypair {
  return Keypair.fromSecretKey(bs58.decode(secret));
}

// --- Balance reads ---

export function getFunderAddress(): string {
  return getFunder().publicKey.toBase58();
}

export async function getUsdcBalance(walletAddress?: string): Promise<number> {
  try {
    const owner = walletAddress
      ? new PublicKey(walletAddress)
      : getFunder().publicKey;
    const ata = getAssociatedTokenAddressSync(
      getUsdcMint(),
      owner,
      false,
      TOKEN_PROGRAM_ID,
    );
    const balance = await getConnection().getTokenAccountBalance(ata);
    return Number(balance.value.uiAmount ?? 0);
  } catch {
    return 0;
  }
}

// --- Fund a user's Solana wallet (SOL for gas + USDC) ---

export async function fundUserWallet(
  userWalletAddress: string,
  usdcAmount: number,
): Promise<string> {
  const connection = getConnection();
  const funder = getFunder();
  const usdcMint = getUsdcMint();
  const userPubkey = new PublicKey(userWalletAddress);

  const tx = new Transaction();

  // Send SOL for gas (0.01 SOL is plenty)
  tx.add(
    SystemProgram.transfer({
      fromPubkey: funder.publicKey,
      toPubkey: userPubkey,
      lamports: Math.floor(0.01 * LAMPORTS_PER_SOL),
    }),
  );

  // Create user's USDC ATA if needed and transfer USDC
  const funderAta = await getOrCreateAssociatedTokenAccount(
    connection,
    funder,
    usdcMint,
    funder.publicKey,
  );
  const userAta = await getOrCreateAssociatedTokenAccount(
    connection,
    funder,
    usdcMint,
    userPubkey,
  );

  const usdcLamports = Math.floor(usdcAmount * 10 ** USDC_DECIMALS);
  tx.add(
    createTransferInstruction(
      funderAta.address,
      userAta.address,
      funder.publicKey,
      usdcLamports,
      [],
      TOKEN_PROGRAM_ID,
    ),
  );

  const sig = await sendAndConfirmTransaction(connection, tx, [funder]);
  console.log(
    `[solana] funded ${userWalletAddress}: 0.01 SOL + ${usdcAmount} USDC tx=${sig}`,
  );
  return sig;
}

// --- Bridge delegate PDA ---

function deriveBridgeDelegatePDA(userAta: PublicKey): PublicKey {
  const seeds = [
    Buffer.from("user_delegate"),
    BRIDGE_MERCHANT_ID.toArrayLike(Buffer, "le", 8),
    getUsdcMint().toBuffer(),
    userAta.toBuffer(),
  ];
  const [pda] = PublicKey.findProgramAddressSync(seeds, BRIDGE_PROGRAM_ID);
  return pda;
}

export function getUserAta(walletAddress: string): PublicKey {
  return getAssociatedTokenAddressSync(
    getUsdcMint(),
    new PublicKey(walletAddress),
    false,
    TOKEN_PROGRAM_ID,
  );
}

export function getBridgeDelegatePDA(walletAddress: string): string {
  const ata = getUserAta(walletAddress);
  return deriveBridgeDelegatePDA(ata).toBase58();
}

/**
 * Approve Bridge's delegate PDA to spend USDC from the user's wallet.
 * This is required for non-custodial card funding.
 * MERCHANT_ID=1 (developer-specific, discovered from Bridge's on-chain tx).
 */
export async function approveBridgeDelegate(
  userSecretKey: string,
  amountUsd: number,
): Promise<string> {
  const connection = getConnection();
  const userKp = keypairFromSecret(userSecretKey);
  const userAta = getUserAta(userKp.publicKey.toBase58());
  const delegatePda = deriveBridgeDelegatePDA(userAta);
  const amountLamports = BigInt(Math.floor(amountUsd * 10 ** USDC_DECIMALS));

  const tx = new Transaction().add(
    createApproveInstruction(
      userAta,
      delegatePda,
      userKp.publicKey,
      amountLamports,
      [],
      TOKEN_PROGRAM_ID,
    ),
  );

  const sig = await sendAndConfirmTransaction(connection, tx, [userKp]);
  console.log(
    `[solana] approved Bridge delegate ${delegatePda.toBase58()} for $${amountUsd} tx=${sig}`,
  );
  return sig;
}

/** Update delegate allowance to a new amount (re-approve) */
export async function updateDelegateAllowance(
  userSecretKey: string,
  newAmountUsd: number,
): Promise<string> {
  return approveBridgeDelegate(userSecretKey, newAmountUsd);
}
