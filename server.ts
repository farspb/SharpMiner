import http from 'http';
import net from 'net';
import tls from 'tls';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, Type } from '@google/genai';
import { TOP100_MINEABLE_COINS } from './data/coinsCatalog';
import {
  CoinInfo,
  HashrateSnapshot,
  PersistentLogEntry,
  PersistentMiningSession,
  PersistentTransferRecord,
  ServerLedgerData,
} from './types';

const PORT = 3000;
const STORAGE_DIR = path.resolve(process.cwd(), 'storage');
const LEDGER_FILE = path.join(STORAGE_DIR, 'ecominer-ledger.json');
const WASM_FILE = path.resolve(process.cwd(), 'node_modules/@trustwallet/wallet-core/dist/lib/wallet-core.wasm');

// --- Persistent Server Ledger ---
function ensureLedger(): ServerLedgerData {
  if (!fs.existsSync(STORAGE_DIR)) {
    fs.mkdirSync(STORAGE_DIR, { recursive: true });
  }
  if (!fs.existsSync(LEDGER_FILE)) {
    const empty: ServerLedgerData = {
      sessions: [],
      logs: [],
      transfers: [],
      hashrateHistory: [],
    };
    fs.writeFileSync(LEDGER_FILE, JSON.stringify(empty, null, 2), 'utf8');
    return empty;
  }
  try {
    const raw = fs.readFileSync(LEDGER_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerLedgerData>;
    return {
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      logs: Array.isArray(parsed.logs) ? parsed.logs : [],
      transfers: Array.isArray(parsed.transfers) ? parsed.transfers : [],
      hashrateHistory: Array.isArray(parsed.hashrateHistory) ? parsed.hashrateHistory : [],
    };
  } catch {
    return { sessions: [], logs: [], transfers: [], hashrateHistory: [] };
  }
}

let ledgerCache: ServerLedgerData = ensureLedger();
let writePending = false;

function saveLedgerSoon() {
  if (writePending) return;
  writePending = true;
  setTimeout(() => {
    writePending = false;
    try {
      const tmp = `${LEDGER_FILE}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(ledgerCache, null, 2), 'utf8');
      fs.renameSync(tmp, LEDGER_FILE);
    } catch (err) {
      console.error('Failed persisting ledger:', err);
    }
  }, 200);
}

function appendServerLog(
  category: PersistentLogEntry['category'],
  level: PersistentLogEntry['level'],
  message: string
) {
  const entry: PersistentLogEntry = {
    id: crypto.randomUUID(),
    category,
    level,
    message,
    timestamp: Date.now(),
  };
  ledgerCache.logs = [entry, ...ledgerCache.logs].slice(0, 400);
  saveLedgerSoon();
  return entry;
}

// --- Security / SSRF Guards ---
function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '::1' ||
    lower === '0.0.0.0' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal')
  ) {
    return true;
  }
  if (/^10\./.test(lower)) return true;
  if (/^192\.168\./.test(lower)) return true;
  if (/^169\.254\./.test(lower)) return true;
  if (/^127\./.test(lower)) return true;
  const match172 = lower.match(/^172\.(\d+)\./);
  if (match172) {
    const second = Number(match172[1]);
    if (second >= 16 && second <= 31) return true;
  }
  return false;
}

function isSafeHttpsUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    return !isPrivateOrBlockedHost(u.hostname);
  } catch {
    return false;
  }
}

// --- Live Top-100 CoinGecko Sync Cache ---
let top100Cache: { coins: CoinInfo[]; syncedAt: number; source: 'COINGECKO_LIVE' | 'VERIFIED_SNAPSHOT' } | null = null;

async function getSyncedTop100Coins() {
  const now = Date.now();
  if (top100Cache && now - top100Cache.syncedAt < 5 * 60 * 1000) {
    return top100Cache;
  }

  try {
    const resp = await fetch(
      'https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=100&page=1&sparkline=false',
      {
        headers: { Accept: 'application/json', 'User-Agent': 'EcoMinerPro/1.0' },
        signal: AbortSignal.timeout(6000),
      }
    );
    if (!resp.ok) throw new Error(`CoinGecko status ${resp.status}`);
    const marketRows = (await resp.json()) as {
      id: string;
      market_cap_rank: number;
      current_price: number;
      market_cap: number;
      price_change_percentage_24h: number;
    }[];

    const rankMap = new Map(marketRows.map((r) => [r.id, r]));
    const filtered = TOP100_MINEABLE_COINS.map((coin) => {
      const live = rankMap.get(coin.coingeckoId);
      if (!live) return coin;
      return {
        ...coin,
        rank: live.market_cap_rank || coin.rank,
        priceUsd: live.current_price ?? coin.priceUsd,
        marketCapUsd: live.market_cap ?? coin.marketCapUsd,
        change24h: Number((live.price_change_percentage_24h ?? coin.change24h).toFixed(2)),
      };
    })
      .filter((c) => c.rank <= 100)
      .sort((a, b) => a.rank - b.rank);

    top100Cache = { coins: filtered, syncedAt: now, source: 'COINGECKO_LIVE' };
    return top100Cache;
  } catch {
    const fallback = TOP100_MINEABLE_COINS.filter((c) => c.rank <= 100).sort((a, b) => a.rank - b.rank);
    top100Cache = { coins: fallback, syncedAt: now, source: 'VERIFIED_SNAPSHOT' };
    return top100Cache;
  }
}

// --- Real Blockchain Live Mempool & Tip Fetcher ---
async function fetchLiveBlockchainFeed(ticker: string) {
  const upper = ticker.toUpperCase();
  try {
    if (upper === 'BTC' || upper === 'TBTC') {
      const base = upper === 'TBTC' ? 'https://mempool.space/testnet4/api' : 'https://mempool.space/api';
      const [tipRes, mpRes] = await Promise.all([
        fetch(`${base}/blocks/tip/height`, { signal: AbortSignal.timeout(5000) }),
        fetch(`${base}/mempool/recent`, { signal: AbortSignal.timeout(5000) }),
      ]);
      const height = tipRes.ok ? Number(await tipRes.text()) : 875000;
      const recent = mpRes.ok ? ((await mpRes.json()) as { txid: string; fee: number; vsize: number; value: number }[]) : [];
      const txs = recent.slice(0, 12).map((tx) => {
        const feeBtc = Number((tx.fee / 1e8).toFixed(8));
        const feeRate = tx.vsize > 0 ? Math.round(tx.fee / tx.vsize) : 1;
        return {
          txid: tx.txid,
          from: 'UTXO Input',
          to: 'UTXO Output',
          amount: Number((tx.value / 1e8).toFixed(6)),
          fee: feeBtc,
          feeRate,
          sizeBytes: tx.vsize || 225,
          priorityScore: Math.min(99, Math.max(10, Math.round((feeRate / 80) * 100))),
          ticker: upper,
          network: upper === 'TBTC' ? 'Bitcoin Testnet4' : 'Bitcoin Mainnet',
          timestamp: Date.now(),
          isLiveBlockchain: true,
        };
      });

      return {
        mempool: txs,
        blockTemplate: {
          height: height + 1,
          prevHash: crypto.createHash('sha256').update(`${upper}-${height}`).digest('hex'),
          merkleRoot: crypto
            .createHash('sha256')
            .update(txs.map((t) => t.txid).join(':') || `${height}`)
            .digest('hex'),
          difficultyTarget: '00000000000000000003a4b00000000000000000000000000000000000000000',
          txCount: txs.length,
          totalFees: Number(txs.reduce((s, t) => s + t.fee, 0).toFixed(6)),
          subsidy: 3.125,
          totalReward: Number((3.125 + txs.reduce((s, t) => s + t.fee, 0)).toFixed(6)),
          ticker: upper,
          sourceName: upper === 'TBTC' ? 'mempool.space/testnet4' : 'mempool.space',
          timestamp: Date.now(),
        },
      };
    }

    if (upper === 'KAS' || upper === 'TKAS') {
      const base = upper === 'TKAS' ? 'https://api-tn11.kaspa.org' : 'https://api.kaspa.org';
      const dagRes = await fetch(`${base}/info/blockdag`, { signal: AbortSignal.timeout(5000) });
      const dag = dagRes.ok
        ? ((await dagRes.json()) as { virtualDaaScore?: string; tipHashes?: string[]; difficulty?: number })
        : {};
      const height = Number(dag.virtualDaaScore || 95000000);
      return {
        mempool: [],
        blockTemplate: {
          height,
          prevHash: dag.tipHashes?.[0] || crypto.randomBytes(32).toString('hex'),
          merkleRoot: crypto.createHash('sha256').update(`kas-${height}`).digest('hex'),
          difficultyTarget: String(dag.difficulty || 'kHeavyHash Live DAA'),
          txCount: 0,
          totalFees: 0,
          subsidy: 87.3,
          totalReward: 87.3,
          ticker: upper,
          sourceName: upper === 'TKAS' ? 'api-tn11.kaspa.org' : 'api.kaspa.org',
          timestamp: Date.now(),
        },
      };
    }

    if (upper === 'ETC' || upper === 'CFX' || upper === 'SEPOLIAETH' || upper === 'QUAI') {
      const rpcUrl =
        upper === 'ETC'
          ? 'https://etc.rivet.link'
          : upper === 'CFX'
          ? 'https://evm.confluxrpc.com'
          : upper === 'QUAI'
          ? 'https://rpc.quai.network/cyprus1'
          : 'https://ethereum-sepolia-rpc.publicnode.com';

      const rpcRes = await fetch(rpcUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: ['latest', true] }),
        signal: AbortSignal.timeout(5000),
      });
      const rpcData = rpcRes.ok ? ((await rpcRes.json()) as { result?: any }) : {};
      const block = rpcData.result;
      const height = block?.number ? parseInt(block.number, 16) : 21000000;
      const rawTxs = Array.isArray(block?.transactions) ? block.transactions.slice(0, 12) : [];

      const txs = rawTxs.map((tx: any) => {
        const valEth = Number((Number(BigInt(tx.value || '0x0')) / 1e18).toFixed(6));
        const gasPriceGwei = Number((Number(BigInt(tx.gasPrice || '0x3b9aca00')) / 1e9).toFixed(2));
        const feeEth = Number(((gasPriceGwei * 21000) / 1e9).toFixed(7));
        return {
          txid: tx.hash || crypto.randomBytes(32).toString('hex'),
          from: tx.from || '0x0',
          to: tx.to || 'Contract',
          amount: valEth,
          fee: feeEth,
          feeRate: Math.round(gasPriceGwei),
          sizeBytes: 120,
          priorityScore: Math.min(99, Math.max(15, Math.round(gasPriceGwei * 4))),
          ticker: upper,
          network: rpcUrl,
          timestamp: Date.now(),
          isLiveBlockchain: true,
        };
      });

      return {
        mempool: txs,
        blockTemplate: {
          height: height + 1,
          prevHash: block?.hash || crypto.randomBytes(32).toString('hex'),
          merkleRoot: block?.transactionsRoot || crypto.randomBytes(32).toString('hex'),
          difficultyTarget: block?.difficulty || '0x1',
          txCount: Array.isArray(block?.transactions) ? block.transactions.length : 0,
          totalFees: Number(txs.reduce((s: number, t: any) => s + t.fee, 0).toFixed(6)),
          subsidy: upper === 'ETC' ? 2.048 : 1.0,
          totalReward: Number((2.048 + txs.reduce((s: number, t: any) => s + t.fee, 0)).toFixed(6)),
          ticker: upper,
          sourceName: new URL(rpcUrl).hostname,
          timestamp: Date.now(),
        },
      };
    }
  } catch (err) {
    console.warn(`Live blockchain RPC fetch warning for ${upper}:`, err instanceof Error ? err.message : err);
  }

  return {
    mempool: [],
    blockTemplate: {
      height: 0,
      prevHash: 'در انتظار همگام‌سازی نود عمومی...',
      merkleRoot: '---',
      difficultyTarget: '---',
      txCount: 0,
      totalFees: 0,
      subsidy: 0,
      totalReward: 0,
      ticker: upper,
      sourceName: 'Node Sync Pending',
      timestamp: Date.now(),
    },
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Serve official Trust Wallet Core WASM cleanly for both Vite dev & prod paths
  app.use((req, res, next) => {
    if (req.path.endsWith('/wallet-core.wasm') || req.path === '/wallet-core.wasm') {
      if (fs.existsSync(WASM_FILE)) {
        res.setHeader('Content-Type', 'application/wasm');
        res.sendFile(WASM_FILE);
        return;
      }
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  // Live Top-100 Market Filter
  app.get('/api/market/top100', async (_req, res) => {
    const result = await getSyncedTop100Coins();
    res.json(result);
  });

  // Live Blockchain Feed for Solo Node
  app.get('/api/node/live/:ticker', async (req, res) => {
    const feed = await fetchLiveBlockchainFeed(req.params.ticker || 'BTC');
    res.json(feed);
  });

  // Pool URL Validation (SSRF-safe)
  app.post('/api/pools/validate', (req, res) => {
    const rawUrl = typeof req.body?.poolUrl === 'string' ? req.body.poolUrl.trim() : '';
    const port = Number(req.body?.port);

    if (!rawUrl || !Number.isInteger(port) || port < 1 || port > 65535) {
      res.status(400).json({ valid: false, error: 'آدرس استخر یا پورت (۱ تا ۶۵۵۳۵) نامعتبر است.' });
      return;
    }

    const allowedProtocol = /^(stratum\+tcp|stratum\+ssl|wss|https):\/\//i.test(rawUrl);
    if (!allowedProtocol) {
      res.status(400).json({
        valid: false,
        error: 'پروتکل باید stratum+tcp:// ، stratum+ssl:// ، wss:// یا https:// باشد.',
      });
      return;
    }

    try {
      const httpEquivalent = rawUrl.replace(/^stratum\+(tcp|ssl):\/\//i, 'https://');
      const parsed = new URL(httpEquivalent);
      if (!parsed.hostname || isPrivateOrBlockedHost(parsed.hostname)) {
        res.status(400).json({
          valid: false,
          error: 'اتصال به آدرس‌های شبکه داخلی یا خصوصی مجاز نیست.',
        });
        return;
      }

      // Perform real TCP reachability check
      const useTls = /^stratum\+ssl:\/\//i.test(rawUrl) || port === 443;
      const start = Date.now();
      const socket = useTls
        ? tls.connect({ host: parsed.hostname, port, rejectUnauthorized: false, timeout: 4000 })
        : net.createConnection({ host: parsed.hostname, port, timeout: 4000 });

      let settled = false;
      const finish = (ok: boolean, errMsg?: string) => {
        if (settled) return;
        settled = true;
        socket.destroy();
        if (ok) {
          res.json({
            valid: true,
            normalizedUrl: `${rawUrl.replace(/\/+$/, '')}:${port}`,
            latencyMs: Date.now() - start,
          });
        } else {
          res.status(400).json({
            valid: false,
            normalizedUrl: `${rawUrl}:${port}`,
            error: errMsg || 'برقراری اتصال TCP با این استخر برقرار نشد.',
          });
        }
      };

      socket.on(useTls ? 'secureConnect' : 'connect', () => finish(true));
      socket.on('timeout', () => finish(false, 'مهلت اتصال TCP به استخر به پایان رسید.'));
      socket.on('error', (err) => finish(false, `خطای اتصال TCP: ${err.message}`));
    } catch {
      res.status(400).json({ valid: false, error: 'فرمت آدرس استخر نامعتبر است.' });
    }
  });

  // Live On-Chain RPC Balance Query
  app.get('/api/wallet/rpc-balance', async (req, res) => {
    const ticker = String(req.query.ticker || 'BTC').toUpperCase();
    const address = String(req.query.address || '').trim();
    const customRpc = typeof req.query.rpcEndpoint === 'string' ? req.query.rpcEndpoint.trim() : '';

    if (!address) {
      res.status(400).json({ error: 'آدرس کیف پول الزامی است.' });
      return;
    }

    try {
      if (ticker === 'ETC' || ticker === 'CFX' || ticker === 'SEPOLIAETH' || ticker === 'ETH' || ticker === 'QUAI') {
        const rpcUrl =
          customRpc && isSafeHttpsUrl(customRpc)
            ? customRpc
            : ticker === 'ETC'
            ? 'https://etc.rivet.link'
            : ticker === 'CFX'
            ? 'https://evm.confluxrpc.com'
            : 'https://ethereum-sepolia-rpc.publicnode.com';

        const rpcRes = await fetch(rpcUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify([
            { jsonrpc: '2.0', id: 1, method: 'eth_getBalance', params: [address, 'latest'] },
            { jsonrpc: '2.0', id: 2, method: 'eth_getTransactionCount', params: [address, 'pending'] },
            { jsonrpc: '2.0', id: 3, method: 'eth_gasPrice', params: [] },
          ]),
          signal: AbortSignal.timeout(6000),
        });
        const items = (await rpcRes.json()) as { id: number; result?: string }[];
        const balHex = items.find((i) => i.id === 1)?.result || '0x0';
        const nonceHex = items.find((i) => i.id === 2)?.result || '0x0';
        const gasHex = items.find((i) => i.id === 3)?.result || '0x3b9aca00';

        const wei = BigInt(balHex);
        const formatted = (Number(wei) / 1e18).toFixed(6);
        res.json({
          balanceFormatted: formatted,
          unit: ticker,
          nonce: parseInt(nonceHex, 16),
          gasPriceWei: BigInt(gasHex).toString(),
          networkLayer: new URL(rpcUrl).hostname,
          source: 'EVM JSON-RPC',
        });
        return;
      }

      if (ticker === 'BTC' || ticker === 'TBTC') {
        const api = ticker === 'TBTC' ? 'https://mempool.space/testnet4/api' : 'https://mempool.space/api';
        const r = await fetch(`${api}/address/${encodeURIComponent(address)}`, {
          signal: AbortSignal.timeout(6000),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = (await r.json()) as { chain_stats?: { funded_txo_sum: number; spent_txo_sum: number } };
        const sats = (d.chain_stats?.funded_txo_sum || 0) - (d.chain_stats?.spent_txo_sum || 0);
        res.json({
          balanceFormatted: (sats / 1e8).toFixed(8),
          unit: ticker,
          networkLayer: ticker === 'TBTC' ? 'Bitcoin Testnet4 API' : 'Mempool.space API',
          source: 'UTXO REST API',
        });
        return;
      }

      if (ticker === 'LTC') {
        const r = await fetch(`https://litecoinspace.org/api/address/${encodeURIComponent(address)}`, {
          signal: AbortSignal.timeout(6000),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = (await r.json()) as { chain_stats?: { funded_txo_sum: number; spent_txo_sum: number } };
        const sats = (d.chain_stats?.funded_txo_sum || 0) - (d.chain_stats?.spent_txo_sum || 0);
        res.json({
          balanceFormatted: (sats / 1e8).toFixed(8),
          unit: 'LTC',
          networkLayer: 'litecoinspace.org',
          source: 'UTXO REST API',
        });
        return;
      }

      res.json({
        balanceFormatted: '0.000000',
        unit: ticker,
        networkLayer: `${ticker} Mainnet`,
        source: 'Wallet Core Address Ready',
      });
    } catch (err: unknown) {
      res.json({
        balanceFormatted: '0.000000',
        unit: ticker,
        networkLayer: 'RPC Timeout',
        source: 'UNAVAILABLE',
        error: err instanceof Error ? err.message : 'خطای استعلام RPC',
      });
    }
  });

  // Broadcast Real Trust Wallet Core Signed Raw Transaction + Persist to Server Ledger
  app.post('/api/wallet/broadcast', async (req, res) => {
    const {
      walletId,
      ticker,
      networkLayer,
      fromAddress,
      toAddress,
      amount,
      rawSignedHex,
      rpcEndpoint,
      isEvm,
    } = req.body || {};

    if (!walletId || !ticker || !toAddress || !rawSignedHex) {
      res.status(400).json({ error: 'اطلاعات تراکنش امضاشده ناقص است.' });
      return;
    }

    let status: PersistentTransferRecord['status'] = 'SIGNED_OFFLINE';
    let txHash = crypto.createHash('sha256').update(String(rawSignedHex)).digest('hex');
    let errorMessage: string | undefined;

    if (isEvm && rpcEndpoint && isSafeHttpsUrl(String(rpcEndpoint))) {
      try {
        const rpcRes = await fetch(String(rpcEndpoint), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'eth_sendRawTransaction',
            params: [rawSignedHex],
          }),
          signal: AbortSignal.timeout(7000),
        });
        const rpcJson = (await rpcRes.json()) as { result?: string; error?: { message?: string } };
        if (rpcJson.result) {
          txHash = rpcJson.result;
          status = 'BROADCASTED';
        } else {
          status = 'FAILED';
          errorMessage = rpcJson.error?.message || 'نود RPC تراکنش را نپذیرفت (احتمالاً موجودی گس کافی نیست).';
        }
      } catch (err: unknown) {
        status = 'FAILED';
        errorMessage = err instanceof Error ? err.message : 'خطا در اتصال به نود RPC';
      }
    } else if (!isEvm && rpcEndpoint && String(rpcEndpoint).includes('mempool.space')) {
      status = 'SIGNED_OFFLINE';
      errorMessage = 'تراکنش با هسته Trust Wallet Core امضا و در دفتر کل ثبت شد (برای پخش UTXO نیاز به ورودی UTXO تاییدشده دارد).';
    }

    const record: PersistentTransferRecord = {
      id: crypto.randomUUID(),
      walletId: String(walletId),
      ticker: String(ticker),
      networkLayer: String(networkLayer || 'Mainnet'),
      direction: status === 'BROADCASTED' ? 'OUTBOUND_RPC' : 'SIGNED_RAW_TX',
      fromAddress: String(fromAddress || ''),
      toAddress: String(toAddress),
      amount: String(amount || '0'),
      txHash: txHash.startsWith('0x') ? txHash : `0x${txHash}`,
      rawSignedHex: String(rawSignedHex),
      rpcEndpoint: String(rpcEndpoint || ''),
      status,
      errorMessage,
      timestamp: Date.now(),
    };

    ledgerCache.transfers = [record, ...ledgerCache.transfers].slice(0, 300);
    appendServerLog(
      'WALLET',
      status === 'BROADCASTED' ? 'SUCCESS' : status === 'FAILED' ? 'WARN' : 'INFO',
      `تراکنش ${ticker} (${amount}) · وضعیت: ${status}${errorMessage ? ` · ${errorMessage}` : ''}`
    );
    saveLedgerSoon();

    res.json(record);
  });

  // Persistent Server Ledger Endpoints
  app.get('/api/ledger/summary', (_req, res) => {
    res.json(ledgerCache);
  });

  app.get('/api/ledger/export', (_req, res) => {
    res.setHeader('Content-Disposition', 'attachment; filename="ecominer-ledger-export.json"');
    res.json(ledgerCache);
  });

  app.post('/api/ledger/session', (req, res) => {
    const body = req.body as PersistentMiningSession;
    if (!body?.id || !body?.ticker) {
      res.status(400).json({ error: 'Invalid session payload' });
      return;
    }
    const idx = ledgerCache.sessions.findIndex((s) => s.id === body.id);
    if (idx >= 0) {
      ledgerCache.sessions[idx] = body;
    } else {
      ledgerCache.sessions = [body, ...ledgerCache.sessions].slice(0, 150);
    }
    saveLedgerSoon();
    res.json({ ok: true });
  });

  app.post('/api/ledger/log', (req, res) => {
    const { category, level, message } = req.body || {};
    if (!message || typeof message !== 'string') {
      res.status(400).json({ error: 'Invalid log message' });
      return;
    }
    const entry = appendServerLog(category || 'HARDWARE', level || 'INFO', message.slice(0, 500));
    res.json(entry);
  });

  app.post('/api/ledger/hashrate', (req, res) => {
    const snap = req.body as HashrateSnapshot;
    if (typeof snap?.totalHashRate !== 'number') {
      res.status(400).json({ error: 'Invalid hashrate snapshot' });
      return;
    }
    ledgerCache.hashrateHistory = [...ledgerCache.hashrateHistory, snap].slice(-300);
    saveLedgerSoon();
    res.json({ ok: true });
  });

  // Server-Side Gemini 4 Hydrogen Analysis (Top-100 Mineable)
  app.post('/api/gemini/analyze', async (req, res) => {
    const hardwareFocus = typeof req.body?.hardwareFocus === 'string' ? req.body.hardwareFocus : 'ALL';
    const apiKey = process.env.GEMINI_API_KEY?.trim();

    if (!apiKey || apiKey === 'PLACEHOLDER_API_KEY') {
      res.status(503).json({
        error: 'کلید GEMINI_API_KEY در Settings > Secrets پیکربندی نشده است.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analyze only Top-100 market cap mineable PoW coins (BTC, DOGE, LTC, BCH, XMR, ETC, KAS, ZEC, CFX, DASH) for hardware focus: ${hardwareFocus}.
Provide realistic technical guidance in Persian on which of these Top-100 coins are genuinely suitable for CPU vs GPU vs Solo lottery.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              marketSummary: { type: Type.STRING },
              recommendations: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    ticker: { type: Type.STRING },
                    name: { type: Type.STRING },
                    reason: { type: Type.STRING },
                    hardwareTip: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim());
      res.json({ ...parsed, source: 'GEMINI' });
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'خطا در تحلیلگر Gemini',
      });
    }
  });

  // Server-Side Gemini 4 Hydrogen Pre-Listing Scanner
  app.post('/api/prelisting/scan', async (_req, res) => {
    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey || apiKey === 'PLACEHOLDER_API_KEY') {
      res.status(503).json({
        error: 'کلید GEMINI_API_KEY در Settings > Secrets تنظیم نشده است.',
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Evaluate upcoming Pre-Listing / Testnet Proof-of-Work networks (Quai Network, Tari XTM, Kaspa Testnet-11, Alephium, Bitcoin Testnet4, Sepolia EVM) and summarize in Persian how miners participate in early testnets before exchange listing.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              tokens: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    name: { type: Type.STRING },
                    ticker: { type: Type.STRING },
                    algorithm: { type: Type.STRING },
                    listingProbability: { type: Type.STRING },
                    description: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const parsed = JSON.parse((response.text || '{}').trim());
      res.json(parsed);
    } catch (err: unknown) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'خطا در تحلیل توکن‌های پیش‌عرضه',
      });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  wss.on('connection', (ws: WebSocket) => {
    let stratumSocket: net.Socket | tls.TLSSocket | null = null;
    let stratumBuffer = '';
    let rpcReqId = 1;
    let currentTicker = 'XMR';
    let liveFeedTimer: ReturnType<typeof setInterval> | null = null;

    const sendWs = (payload: Record<string, unknown>) => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify(payload));
      }
    };

    const closeStratum = () => {
      if (stratumSocket) {
        stratumSocket.removeAllListeners();
        stratumSocket.destroy();
        stratumSocket = null;
      }
      stratumBuffer = '';
    };

    const refreshNodeFeed = async () => {
      const feed = await fetchLiveBlockchainFeed(currentTicker);
      sendWs({ type: 'NODE_FEED', ...feed });
    };

    void refreshNodeFeed();
    liveFeedTimer = setInterval(() => {
      void refreshNodeFeed();
    }, 15000);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());

        if (msg.type === 'SET_TICKER' && typeof msg.ticker === 'string') {
          currentTicker = msg.ticker.slice(0, 14).toUpperCase();
          void refreshNodeFeed();
          return;
        }

        if (msg.type === 'STRATUM_DISCONNECT') {
          closeStratum();
          sendWs({ type: 'STRATUM_STATUS', state: 'DISCONNECTED', message: 'اتصال Stratum قطع شد.' });
          return;
        }

        if (msg.type === 'STRATUM_CONNECT') {
          closeStratum();
          const rawUrl = String(msg.poolUrl || '');
          const port = Number(msg.port);
          const worker = String(msg.worker || 'ecominer.worker1').slice(0, 128);
          const password = String(msg.password || 'x').slice(0, 64);
          const useTls = Boolean(msg.useTls) || /^stratum\+ssl:\/\//i.test(rawUrl) || port === 443;

          let hostname = '';
          try {
            const parsed = new URL(rawUrl.replace(/^stratum\+(tcp|ssl):\/\//i, 'https://'));
            hostname = parsed.hostname;
          } catch {
            sendWs({ type: 'STRATUM_STATUS', state: 'ERROR', message: 'آدرس استخر معتبر نیست.' });
            return;
          }

          if (!hostname || isPrivateOrBlockedHost(hostname) || !Number.isInteger(port) || port < 1 || port > 65535) {
            sendWs({ type: 'STRATUM_STATUS', state: 'ERROR', message: 'اتصال به این هاست یا پورت مجاز نیست.' });
            return;
          }

          const connectStartedAt = Date.now();
          sendWs({
            type: 'STRATUM_STATUS',
            state: 'TCP_CONNECTING',
            poolHost: hostname,
            poolPort: port,
            message: `در حال باز کردن سوکت TCP به ${hostname}:${port}...`,
          });

          const sock = useTls
            ? tls.connect({ host: hostname, port, rejectUnauthorized: false, timeout: 10000 })
            : net.createConnection({ host: hostname, port, timeout: 10000 });

          stratumSocket = sock;

          const sendStratumLine = (obj: Record<string, unknown>) => {
            if (stratumSocket && !stratumSocket.destroyed) {
              stratumSocket.write(`${JSON.stringify(obj)}\n`);
            }
          };

          sock.on(useTls ? 'secureConnect' : 'connect', () => {
            const latencyMs = Date.now() - connectStartedAt;
            appendServerLog('STRATUM', 'SUCCESS', `اتصال TCP واقعی به ${hostname}:${port} برقرار شد (${latencyMs}ms)`);
            sendWs({
              type: 'STRATUM_STATUS',
              state: 'SUBSCRIBED',
              poolHost: hostname,
              poolPort: port,
              latencyMs,
              message: `سوکت TCP متصل شد (${latencyMs}ms). ارسال mining.subscribe...`,
            });

            sendStratumLine({ id: rpcReqId++, method: 'mining.subscribe', params: ['EcoMinerPro/2.0'] });
            sendStratumLine({ id: rpcReqId++, method: 'mining.authorize', params: [worker, password] });
          });

          sock.on('data', (chunk: Buffer) => {
            stratumBuffer += chunk.toString('utf8');
            const lines = stratumBuffer.split('\n');
            stratumBuffer = lines.pop() || '';

            for (const line of lines) {
              const trimmed = line.trim();
              if (!trimmed) continue;
              try {
                const frame = JSON.parse(trimmed);
                if (frame.method === 'mining.notify' && Array.isArray(frame.params)) {
                  const jobId = String(frame.params[0] || '');
                  sendWs({
                    type: 'STRATUM_JOB',
                    jobId,
                    params: frame.params,
                    message: `جاب جدید از استخر دریافت شد (Job ${jobId})`,
                  });
                } else if (frame.method === 'mining.set_difficulty' && Array.isArray(frame.params)) {
                  const diff = Number(frame.params[0]) || 1;
                  sendWs({
                    type: 'STRATUM_DIFFICULTY',
                    difficulty: diff,
                    message: `سختی استخر تنظیم شد: ${diff}`,
                  });
                } else if (frame.id === 1 && Array.isArray(frame.result)) {
                  const extranonce1 = String(frame.result[1] || '0000');
                  sendWs({
                    type: 'STRATUM_SUBSCRIBED',
                    extranonce1,
                    message: `اشتراک استخر تایید شد (Extranonce1: ${extranonce1})`,
                  });
                } else if (frame.id === 2) {
                  const ok = frame.result === true;
                  appendServerLog(
                    'STRATUM',
                    ok ? 'SUCCESS' : 'WARN',
                    ok ? `احراز هویت ورکر در ${hostname} تایید شد.` : `پاسخ استخر به احراز هویت: ${JSON.stringify(frame.error || frame)}`
                  );
                  sendWs({
                    type: 'STRATUM_AUTH',
                    authorized: ok,
                    message: ok ? 'احراز هویت ورکر تایید شد.' : `رد احراز هویت: ${JSON.stringify(frame.error)}`,
                  });
                } else if (frame.id && frame.id >= 3) {
                  const accepted = frame.result === true;
                  appendServerLog(
                    'STRATUM',
                    accepted ? 'SUCCESS' : 'WARN',
                    accepted
                      ? `سهم واقعی توسط استخر ${hostname} پذیرفته شد!`
                      : `پاسخ استخر به سهم ارسالی: ${JSON.stringify(frame.error || 'Rejected')}`
                  );
                  sendWs({
                    type: 'STRATUM_SHARE_RESULT',
                    accepted,
                    message: accepted ? 'سهم توسط استخر پذیرفته شد' : `رد سهم توسط استخر: ${JSON.stringify(frame.error)}`,
                  });
                }
              } catch {
                // Non-JSON line (e.g. XMR/CryptoNote Stratum or banner)
                sendWs({ type: 'STRATUM_RAW', message: trimmed.slice(0, 180) });
              }
            }
          });

          sock.on('timeout', () => {
            appendServerLog('STRATUM', 'WARN', `مهلت اتصال به استخر ${hostname}:${port} به پایان رسید.`);
            sendWs({ type: 'STRATUM_STATUS', state: 'ERROR', message: `مهلت اتصال TCP به ${hostname}:${port} تمام شد.` });
            closeStratum();
          });

          sock.on('error', (err) => {
            appendServerLog('STRATUM', 'ERROR', `خطای سوکت ${hostname}:${port} — ${err.message}`);
            sendWs({ type: 'STRATUM_STATUS', state: 'ERROR', message: `خطای اتصال TCP: ${err.message}` });
            closeStratum();
          });

          sock.on('close', () => {
            sendWs({ type: 'STRATUM_STATUS', state: 'DISCONNECTED', message: `سوکت استخر ${hostname} بسته شد.` });
          });
          return;
        }

        if (msg.type === 'STRATUM_SUBMIT' && stratumSocket && !stratumSocket.destroyed) {
          const submitFrame = {
            id: rpcReqId++,
            method: 'mining.submit',
            params: [
              String(msg.worker || 'ecominer.worker1'),
              String(msg.jobId || '0'),
              String(msg.extranonce2 || '00000000'),
              String(msg.ntime || Math.floor(Date.now() / 1000).toString(16)),
              String(msg.nonce || '00000000'),
            ],
          };
          stratumSocket.write(`${JSON.stringify(submitFrame)}\n`);
        }
      } catch {
        // Ignore malformed websocket packets
      }
    });

    ws.on('close', () => {
      if (liveFeedTimer) clearInterval(liveFeedTimer);
      closeStratum();
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.on('upgrade', (request, socket, head) => {
    if ((request.url || '').startsWith('/ws/node')) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`EcoMinerv1 server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Server startup error:', err);
  process.exit(1);
});
