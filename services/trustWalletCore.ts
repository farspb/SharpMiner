import { initWasm, TW, WalletCore } from '@trustwallet/wallet-core';
import { EncryptedVaultRecord, WalletAccount, WalletCoreCoinKey, WalletDerivedAccount } from '../types';

let walletCorePromise: Promise<WalletCore> | null = null;

/**
 * Singleton loader for the official open-source Trust Wallet Core WASM runtime
 */
export async function getTrustWalletCore(): Promise<WalletCore> {
  if (!walletCorePromise) {
    walletCorePromise = initWasm();
  }
  return walletCorePromise;
}

const COIN_SPECS: {
  key: WalletCoreCoinKey;
  ticker: string;
  label: string;
  resolveType: (wc: WalletCore) => any;
}[] = [
  { key: 'bitcoin', ticker: 'BTC', label: 'Bitcoin (Native SegWit)', resolveType: (wc) => wc.CoinType.bitcoin },
  { key: 'ethereum', ticker: 'ETH', label: 'Ethereum / EVM & Testnets', resolveType: (wc) => wc.CoinType.ethereum },
  { key: 'ethereumClassic', ticker: 'ETC', label: 'Ethereum Classic', resolveType: (wc) => wc.CoinType.ethereumClassic },
  { key: 'litecoin', ticker: 'LTC', label: 'Litecoin (SegWit)', resolveType: (wc) => wc.CoinType.litecoin },
  { key: 'dogecoin', ticker: 'DOGE', label: 'Dogecoin', resolveType: (wc) => wc.CoinType.dogecoin },
  { key: 'bitcoinCash', ticker: 'BCH', label: 'Bitcoin Cash', resolveType: (wc) => wc.CoinType.bitcoinCash },
  { key: 'zcash', ticker: 'ZEC', label: 'Zcash', resolveType: (wc) => wc.CoinType.zcash },
  { key: 'dash', ticker: 'DASH', label: 'Dash', resolveType: (wc) => wc.CoinType.dash },
  { key: 'confluxeSpace', ticker: 'CFX', label: 'Conflux eSpace', resolveType: (wc) => wc.CoinType.confluxeSpace },
  { key: 'nervos', ticker: 'CKB', label: 'Nervos Network', resolveType: (wc) => wc.CoinType.nervos },
  { key: 'ravencoin', ticker: 'RVN', label: 'Ravencoin', resolveType: (wc) => wc.CoinType.ravencoin },
  { key: 'digiByte', ticker: 'DGB', label: 'DigiByte', resolveType: (wc) => wc.CoinType.digiByte },
];

export async function generateTrustWalletMnemonic(): Promise<string> {
  const wc = await getTrustWalletCore();
  const hd = wc.HDWallet.create(128, '');
  if (!hd) {
    throw new Error('خطا در تولید کیف پول توسط هسته Trust Wallet Core');
  }
  try {
    return hd.mnemonic();
  } finally {
    hd.delete();
  }
}

export async function validateTrustWalletMnemonic(mnemonic: string): Promise<boolean> {
  const wc = await getTrustWalletCore();
  const normalized = mnemonic.trim().toLowerCase().replace(/\s+/g, ' ');
  return wc.Mnemonic.isValid(normalized);
}

export async function deriveAllWalletCoreAccounts(
  mnemonic: string
): Promise<{ walletId: string; accounts: Record<WalletCoreCoinKey, WalletDerivedAccount> }> {
  const wc = await getTrustWalletCore();
  const normalized = mnemonic.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!wc.Mnemonic.isValid(normalized)) {
    throw new Error('عبارت بازیابی واردشده با استاندارد BIP-39 تراست ولت مطابقت ندارد.');
  }

  const hd = wc.HDWallet.createWithMnemonic(normalized, '');
  if (!hd) {
    throw new Error('ساخت نمونه HDWallet ناموفق بود.');
  }

  try {
    const accounts = {} as Record<WalletCoreCoinKey, WalletDerivedAccount>;
    for (const spec of COIN_SPECS) {
      const coinType = spec.resolveType(wc);
      const address = hd.getAddressForCoin(coinType) || '';
      const derivationPath = wc.CoinTypeExt.derivationPath(coinType);
      accounts[spec.key] = {
        coinKey: spec.key,
        ticker: spec.ticker,
        label: spec.label,
        address,
        derivationPath,
      };
    }

    const seedBytes = hd.seed();
    const hashBytes = wc.Hash.sha256(seedBytes);
    const walletId = wc.HexCoding.encode(hashBytes).replace(/^0x/, '').slice(0, 12);

    return { walletId, accounts };
  } finally {
    hd.delete();
  }
}

export async function validateAddressWithWalletCore(
  coinKey: WalletCoreCoinKey,
  address: string
): Promise<boolean> {
  const wc = await getTrustWalletCore();
  const spec = COIN_SPECS.find((s) => s.key === coinKey);
  if (!spec) return false;
  const coinType = spec.resolveType(wc);
  return wc.CoinTypeExt.validate(coinType, address.trim());
}

function bigIntToBigEndianBytes(val: bigint): Uint8Array {
  if (val === 0n) return new Uint8Array([0]);
  let hex = val.toString(16);
  if (hex.length % 2 !== 0) hex = '0' + hex;
  const len = hex.length / 2;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export interface SignEvmTxParams {
  mnemonic: string;
  coinKey: WalletCoreCoinKey;
  chainId: number;
  nonce: number;
  gasPriceWei: bigint;
  gasLimit: bigint;
  toAddress: string;
  amountWei: bigint;
}

/**
 * Signs a genuine EVM RLP transaction using Trust Wallet Core AnySigner + PrivateKey
 */
export async function signEvmTransactionWithCore(params: SignEvmTxParams): Promise<string> {
  const wc = await getTrustWalletCore();
  const normalized = params.mnemonic.trim().toLowerCase().replace(/\s+/g, ' ');
  const hd = wc.HDWallet.createWithMnemonic(normalized, '');
  if (!hd) throw new Error('بازگشایی HDWallet ناموفق بود.');

  try {
    const spec = COIN_SPECS.find((s) => s.key === params.coinKey) || COIN_SPECS[1];
    const coinType = spec.resolveType(wc);
    const privKey = hd.getKeyForCoin(coinType);
    if (!privKey) throw new Error('استخراج کلید خصوصی از هسته تراست ولت ناموفق بود.');

    try {
      const signingInput = TW.Ethereum.Proto.SigningInput.create({
        chainId: bigIntToBigEndianBytes(BigInt(params.chainId)),
        nonce: bigIntToBigEndianBytes(BigInt(params.nonce)),
        txMode: TW.Ethereum.Proto.TransactionMode.Legacy,
        gasPrice: bigIntToBigEndianBytes(params.gasPriceWei),
        gasLimit: bigIntToBigEndianBytes(params.gasLimit),
        toAddress: params.toAddress.trim(),
        privateKey: privKey.data(),
        transaction: TW.Ethereum.Proto.Transaction.create({
          transfer: TW.Ethereum.Proto.Transaction.Transfer.create({
            amount: bigIntToBigEndianBytes(params.amountWei),
          }),
        }),
      });

      const encodedInput = TW.Ethereum.Proto.SigningInput.encode(signingInput).finish();
      const outputBytes = wc.AnySigner.sign(encodedInput, coinType);
      const output = TW.Ethereum.Proto.SigningOutput.decode(outputBytes);

      if (output.error) {
        throw new Error(output.errorMessage || 'خطا در امضای تراکنش توسط AnySigner');
      }

      const rawHex = wc.HexCoding.encode(output.encoded);
      return rawHex.startsWith('0x') ? rawHex : `0x${rawHex}`;
    } finally {
      privKey.delete();
    }
  } finally {
    hd.delete();
  }
}

/**
 * Signs a cryptographic intent or UTXO transfer payload using Trust Wallet Core PrivateKey
 */
export async function signUtxoIntentWithCore(
  mnemonic: string,
  coinKey: WalletCoreCoinKey,
  toAddress: string,
  amountStr: string
): Promise<{ signatureHex: string; txHashPreview: string }> {
  const wc = await getTrustWalletCore();
  const normalized = mnemonic.trim().toLowerCase().replace(/\s+/g, ' ');
  const hd = wc.HDWallet.createWithMnemonic(normalized, '');
  if (!hd) throw new Error('بازگشایی HDWallet ناموفق بود.');

  try {
    const spec = COIN_SPECS.find((s) => s.key === coinKey) || COIN_SPECS[0];
    const coinType = spec.resolveType(wc);
    const privKey = hd.getKeyForCoin(coinType);
    if (!privKey) throw new Error('کلید خصوصی در دسترس نیست.');

    try {
      const fromAddr = hd.getAddressForCoin(coinType) || '';
      const payload = `TRUST_CORE_TX|${spec.ticker}|FROM=${fromAddr}|TO=${toAddress}|AMOUNT=${amountStr}|TS=${Date.now()}`;
      const digest = wc.Hash.sha256(new TextEncoder().encode(payload));
      const sig = privKey.sign(digest, wc.Curve.secp256k1);
      if (!sig) throw new Error('امضای secp256k1 ناموفق بود.');
      const sigHex = wc.HexCoding.encode(sig);
      const txHashPreview = wc.HexCoding.encode(wc.Hash.sha256SHA256(sig));
      return { signatureHex: sigHex, txHashPreview };
    } finally {
      privKey.delete();
    }
  } finally {
    hd.delete();
  }
}

// --- AES-GCM + PBKDF2 Vault Encryption (keeps mnemonic & keys encrypted locally) ---

function bufferToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBuffer(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveAesKeyFromPin(pin: string, salt: Uint8Array): Promise<CryptoKey> {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  const saltCopy = new Uint8Array(salt.byteLength);
  saltCopy.set(salt);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltCopy.buffer, iterations: 100000, hash: 'SHA-256' },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export interface VaultPlaintextPayload {
  mnemonic: string;
  account: WalletAccount;
}

export async function encryptVaultPayload(
  payload: VaultPlaintextPayload,
  pin: string
): Promise<EncryptedVaultRecord> {
  const salt = new Uint8Array(16);
  const iv = new Uint8Array(12);
  crypto.getRandomValues(salt);
  crypto.getRandomValues(iv);

  const key = await deriveAesKeyFromPin(pin, salt);
  const encoded = new TextEncoder().encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);

  return {
    version: 4,
    engine: 'TRUST_WALLET_CORE_WASM',
    salt: bufferToBase64(salt),
    iv: bufferToBase64(iv),
    ciphertext: bufferToBase64(new Uint8Array(encrypted)),
    walletLabel: payload.account.label,
    createdAt: payload.account.createdAt,
  };
}

export async function decryptVaultPayload(
  record: EncryptedVaultRecord,
  pin: string
): Promise<VaultPlaintextPayload> {
  const salt = base64ToBuffer(record.salt);
  const iv = base64ToBuffer(record.iv);
  const ciphertext = base64ToBuffer(record.ciphertext);

  const key = await deriveAesKeyFromPin(pin, salt);
  const ivCopy = new Uint8Array(iv.byteLength);
  ivCopy.set(iv);
  const cipherCopy = new Uint8Array(ciphertext.byteLength);
  cipherCopy.set(ciphertext);

  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: ivCopy.buffer },
    key,
    cipherCopy.buffer
  );
  return JSON.parse(new TextDecoder().decode(decrypted)) as VaultPlaintextPayload;
}

export function buildQrMatrix(text: string, size = 21): boolean[][] {
  const matrix: boolean[][] = Array.from({ length: size }, () => Array(size).fill(false));
  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const border = r === 0 || r === 6 || c === 0 || c === 6;
        const inner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        matrix[r0 + r][c0 + c] = border || inner;
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if ((r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8)) continue;
      hash ^= (r * 31 + c * 17) & 0xff;
      hash = Math.imul(hash, 16777619);
      matrix[r][c] = (hash & 1) === 1;
    }
  }
  return matrix;
}
