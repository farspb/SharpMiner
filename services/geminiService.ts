import {
  CoinInfo,
  GeminiMarketReport,
  HashrateSnapshot,
  PersistentLogEntry,
  PersistentMiningSession,
  PersistentTransferRecord,
  PreListingToken,
  ServerLedgerData,
  WalletCoreCoinKey,
} from '../types';

export interface Top100SyncResult {
  coins: CoinInfo[];
  syncedAt: number;
  source: 'COINGECKO_LIVE' | 'VERIFIED_SNAPSHOT';
}

export async function fetchTop100MineableCoins(): Promise<Top100SyncResult> {
  const response = await fetch('/api/market/top100');
  if (!response.ok) {
    throw new Error('خطا در دریافت رتبه‌بندی ۱۰۰ ارز برتر بازار');
  }
  return (await response.json()) as Top100SyncResult;
}

export async function analyzeMarketWithGemini(
  hardwareFocus: 'ALL' | 'CPU' | 'GPU' = 'ALL'
): Promise<GeminiMarketReport> {
  const response = await fetch('/api/gemini/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hardwareFocus }),
  });

  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'خطا در تحلیلگر هوشمند سرور');
  }
  return payload as GeminiMarketReport;
}

export async function scanPreListingOpportunities(): Promise<{
  summary: string;
  tokens: Partial<PreListingToken>[];
}> {
  const response = await fetch('/api/prelisting/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || 'خطا در رصد توکن‌های پیش‌عرضه');
  }
  return payload;
}

export interface PoolValidationResult {
  valid: boolean;
  normalizedUrl: string;
  latencyMs?: number;
  error?: string;
}

export async function validateCustomPool(
  poolUrl: string,
  port: number
): Promise<PoolValidationResult> {
  const response = await fetch('/api/pools/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ poolUrl, port }),
  });
  const data = await response.json().catch(() => ({ valid: false, error: 'پاسخ نامعتبر از سرور' }));
  return data as PoolValidationResult;
}

export interface RpcBalanceResult {
  balanceFormatted: string;
  unit: string;
  nonce?: number;
  gasPriceWei?: string;
  networkLayer: string;
  source: string;
  error?: string;
}

export async function fetchLiveRpcBalance(
  ticker: string,
  coinKey: WalletCoreCoinKey,
  address: string,
  rpcEndpoint?: string
): Promise<RpcBalanceResult> {
  const params = new URLSearchParams({
    ticker,
    coinKey,
    address,
    ...(rpcEndpoint ? { rpcEndpoint } : {}),
  });
  const response = await fetch(`/api/wallet/rpc-balance?${params.toString()}`);
  const data = await response.json().catch(() => ({ balanceFormatted: '0', unit: ticker, networkLayer: 'RPC', source: 'ERROR' }));
  return data as RpcBalanceResult;
}

export interface BroadcastTxPayload {
  walletId: string;
  ticker: string;
  networkLayer: string;
  fromAddress: string;
  toAddress: string;
  amount: string;
  rawSignedHex: string;
  rpcEndpoint: string;
  isEvm: boolean;
}

export async function broadcastSignedTransaction(
  payload: BroadcastTxPayload
): Promise<PersistentTransferRecord> {
  const response = await fetch('/api/wallet/broadcast', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(data.error || 'خطا در پخش تراکنش روی شبکه');
  }
  return data as PersistentTransferRecord;
}

// --- Persistent Server Ledger APIs ---

export async function fetchServerLedger(): Promise<ServerLedgerData> {
  const response = await fetch('/api/ledger/summary');
  if (!response.ok) {
    throw new Error('خطا در دریافت تاریخچه دائمی از سرور');
  }
  return (await response.json()) as ServerLedgerData;
}

export async function persistMiningSession(session: PersistentMiningSession): Promise<void> {
  await fetch('/api/ledger/session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(session),
  }).catch(() => undefined);
}

export async function persistLogEntry(entry: Omit<PersistentLogEntry, 'id'>): Promise<void> {
  await fetch('/api/ledger/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(entry),
  }).catch(() => undefined);
}

export async function persistHashrateSnapshot(snapshot: HashrateSnapshot): Promise<void> {
  await fetch('/api/ledger/hashrate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(snapshot),
  }).catch(() => undefined);
}