export type HardwareMode = 'CPU' | 'GPU' | 'HYBRID';

export type PowerProfile = 'MOBILE_SAFE' | 'BALANCED' | 'MAX_PERFORMANCE';

export type MiningMode = 'PUBLIC_POOL' | 'PRIVATE_POOL' | 'SOLO_NODE' | 'PRE_LISTING';

export type AppView = 'CONSOLE' | 'COINS_POOLS' | 'PRE_LISTING' | 'SOLO_HUNTER' | 'WALLET' | 'LEDGER';

export type MinerStatus = 'IDLE' | 'CONNECTING' | 'RUNNING' | 'SOLO_HUNTING' | 'STOPPED';

export type SoloTargetMode = 'FULL_BLOCK' | 'TX_BOUNTY';

export type WalletCoreCoinKey =
  | 'bitcoin'
  | 'ethereum'
  | 'ethereumClassic'
  | 'litecoin'
  | 'dogecoin'
  | 'bitcoinCash'
  | 'zcash'
  | 'dash'
  | 'confluxeSpace'
  | 'nervos'
  | 'ravencoin'
  | 'digiByte';

export interface PoolInfo {
  id: string;
  name: string;
  url: string;
  port: number;
  useTls?: boolean;
  region: string;
  feePercent: number;
  minPayout: string;
  isCustom?: boolean;
  workerName?: string;
}

export interface CoinInfo {
  id: string;
  coingeckoId: string;
  rank: number;
  name: string;
  ticker: string;
  algorithm: string;
  hardwareSupport: HardwareMode;
  networkType: string;
  walletCoreCoinKey: WalletCoreCoinKey;
  derivationPath: string;
  chainId?: number;
  rpcEndpoint?: string;
  explorerUrl: string;
  difficulty: 'Low' | 'Medium' | 'High';
  difficultyScore: number;
  blockReward: number;
  blockTimeSec: number;
  priceUsd: number;
  marketCapUsd: number;
  change24h: number;
  efficiency: string;
  description: string;
  pools: PoolInfo[];
}

export interface PreListingToken {
  id: string;
  name: string;
  ticker: string;
  stage: 'TESTNET_ACTIVE' | 'PRE_MAINNET' | 'LISTING_SOON';
  expectedListingWindow: string;
  algorithm: string;
  hardwareSupport: HardwareMode;
  networkName: string;
  walletCoreCoinKey: WalletCoreCoinKey;
  chainId?: number;
  rpcEndpoint: string;
  poolUrl: string;
  poolPort: number;
  useTls?: boolean;
  faucetUrl?: string;
  explorerUrl: string;
  listingProbability: string;
  description: string;
}

export interface StratumLiveState {
  state: 'DISCONNECTED' | 'TCP_CONNECTING' | 'SUBSCRIBED' | 'AUTHORIZED' | 'ERROR';
  poolHost: string;
  poolPort: number;
  extranonce1: string;
  difficulty: number;
  currentJobId: string;
  lastPoolMessage: string;
  acceptedShares: number;
  rejectedShares: number;
  latencyMs: number | null;
}

export interface MiningStats {
  hashes: number;
  cpuHashRate: number;
  gpuHashRate: number;
  totalHashRate: number;
  uptime: number;
  cpuLoad: number;
  gpuLoad: number;
  acceptedShares: number;
  rejectedShares: number;
  activeThreads: number;
  webGpuActive: boolean;
  estimatedTempC: number;
}

export interface DeviceCapabilities {
  cpuCores: number;
  deviceMemoryGb: number | null;
  webGpuSupported: boolean;
  gpuAdapterName: string;
  isMobile: boolean;
}

export interface MempoolTransaction {
  txid: string;
  from: string;
  to: string;
  amount: number;
  fee: number;
  feeRate: number;
  sizeBytes: number;
  priorityScore: number;
  ticker: string;
  network: string;
  timestamp: number;
  isLiveBlockchain: boolean;
}

export interface BlockTemplate {
  height: number;
  prevHash: string;
  merkleRoot: string;
  difficultyTarget: string;
  txCount: number;
  totalFees: number;
  subsidy: number;
  totalReward: number;
  ticker: string;
  sourceName: string;
  timestamp: number;
}

export interface SoloSolveRecord {
  id: string;
  mode: SoloTargetMode;
  reference: string;
  ticker: string;
  nonce: number;
  hash: string;
  timestamp: number;
}

export interface WalletDerivedAccount {
  coinKey: WalletCoreCoinKey;
  ticker: string;
  label: string;
  address: string;
  derivationPath: string;
}

export interface WalletNotification {
  id: string;
  title: string;
  message: string;
  read: boolean;
  timestamp: number;
}

export interface WalletAccount {
  walletId: string;
  label: string;
  coreEngine: string;
  createdAt: number;
  accounts: Record<WalletCoreCoinKey, WalletDerivedAccount>;
  lastActiveTicker?: string;
  customPools?: Record<string, PoolInfo[]>;
  notifications: WalletNotification[];
}

export interface EncryptedVaultRecord {
  version: number;
  engine: 'TRUST_WALLET_CORE_WASM';
  salt: string;
  iv: string;
  ciphertext: string;
  walletLabel: string;
  createdAt: number;
}

export interface PersistentMiningSession {
  id: string;
  ticker: string;
  algorithm: string;
  mode: MiningMode;
  hardwareMode: HardwareMode;
  targetEndpoint: string;
  avgTotalHashRate: number;
  avgCpuHashRate: number;
  avgGpuHashRate: number;
  totalHashes: number;
  acceptedShares: number;
  rejectedShares: number;
  startedAt: number;
  endedAt?: number;
}

export interface PersistentLogEntry {
  id: string;
  category: 'STRATUM' | 'HARDWARE' | 'RPC' | 'SOLO' | 'WALLET' | 'PRE_LISTING';
  level: 'INFO' | 'SUCCESS' | 'WARN' | 'ERROR';
  message: string;
  timestamp: number;
}

export interface PersistentTransferRecord {
  id: string;
  walletId: string;
  ticker: string;
  networkLayer: string;
  direction: 'OUTBOUND_RPC' | 'SIGNED_RAW_TX' | 'TESTNET_BROADCAST';
  fromAddress: string;
  toAddress: string;
  amount: string;
  txHash: string;
  rawSignedHex: string;
  rpcEndpoint: string;
  status: 'BROADCASTED' | 'SIGNED_OFFLINE' | 'FAILED';
  errorMessage?: string;
  timestamp: number;
}

export interface HashrateSnapshot {
  timestamp: number;
  ticker: string;
  cpuHashRate: number;
  gpuHashRate: number;
  totalHashRate: number;
}

export interface ServerLedgerData {
  sessions: PersistentMiningSession[];
  logs: PersistentLogEntry[];
  transfers: PersistentTransferRecord[];
  hashrateHistory: HashrateSnapshot[];
}

export interface GeminiMarketReport {
  marketSummary: string;
  recommendations: {
    ticker: string;
    name: string;
    reason: string;
    hardwareTip: string;
  }[];
  source: 'GEMINI';
}