import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Copy,
  Check,
  Download,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  X,
  History,
  RefreshCw,
} from 'lucide-react';
import {
  CoinInfo,
  PersistentTransferRecord,
  PreListingToken,
  WalletAccount,
  WalletCoreCoinKey,
  WalletDerivedAccount,
} from '../types';
import { buildQrMatrix, validateAddressWithWalletCore } from '../services/trustWalletCore';
import { fetchLiveRpcBalance, RpcBalanceResult } from '../services/geminiService';

interface WalletHubProps {
  wallet: WalletAccount;
  coins: CoinInfo[];
  preListingTokens: PreListingToken[];
  activeCoin: CoinInfo;
  transfers: PersistentTransferRecord[];
  onSelectCoin: (coin: CoinInfo) => void;
  onSignAndBroadcast: (params: {
    ticker: string;
    coinKey: WalletCoreCoinKey;
    toAddress: string;
    amountEthOrCoin: string;
    pinConfirm: string;
    chainId?: number;
    rpcEndpoint?: string;
    networkLayer: string;
  }) => Promise<PersistentTransferRecord>;
  onRefreshLedger: () => void;
  onExportBackup: () => string;
  onRevealMnemonic: (pin: string) => Promise<string>;
  onLockWallet: () => void;
}

interface NetworkSendTarget {
  id: string;
  ticker: string;
  label: string;
  coinKey: WalletCoreCoinKey;
  chainId?: number;
  rpcEndpoint?: string;
  networkLayer: string;
}

const WalletHub: React.FC<WalletHubProps> = ({
  wallet,
  coins,
  preListingTokens,
  activeCoin,
  transfers,
  onSelectCoin,
  onSignAndBroadcast,
  onRefreshLedger,
  onExportBackup,
  onRevealMnemonic,
  onLockWallet,
}) => {
  const accountEntries = Object.values(wallet.accounts) as WalletDerivedAccount[];
  const [selectedCoinKey, setSelectedCoinKey] = useState<WalletCoreCoinKey>(activeCoin.walletCoreCoinKey);
  const [copiedKey, setCopiedKey] = useState<string>('');
  const [showReceiveModal, setShowReceiveModal] = useState(false);

  // Send Targets combining Top-100 coins + EVM/UTXO Testnets for real RPC balance & broadcast
  const sendTargets = useMemo<NetworkSendTarget[]>(() => {
    const mainnetTargets: NetworkSendTarget[] = coins.map((c) => ({
      id: `main-${c.ticker}`,
      ticker: c.ticker,
      label: `${c.name} (${c.ticker} Mainnet)`,
      coinKey: c.walletCoreCoinKey,
      chainId: c.chainId,
      rpcEndpoint: c.rpcEndpoint,
      networkLayer: c.networkType,
    }));
    const testnetTargets: NetworkSendTarget[] = preListingTokens.map((p) => ({
      id: `pre-${p.id}`,
      ticker: p.ticker,
      label: `${p.name} (${p.ticker})`,
      coinKey: p.walletCoreCoinKey,
      chainId: p.chainId,
      rpcEndpoint: p.rpcEndpoint,
      networkLayer: p.networkName,
    }));
    return [...mainnetTargets, ...testnetTargets];
  }, [coins, preListingTokens]);

  const [selectedTargetId, setSelectedTargetId] = useState<string>(`main-${activeCoin.ticker}`);
  const activeTarget = useMemo(
    () => sendTargets.find((t) => t.id === selectedTargetId) || sendTargets[0],
    [sendTargets, selectedTargetId]
  );

  // Live RPC Balance state
  const [rpcInfo, setRpcInfo] = useState<RpcBalanceResult | null>(null);
  const [isLoadingRpc, setIsLoadingRpc] = useState(false);

  const selectedDerivedAccount = wallet.accounts[selectedCoinKey] || accountEntries[0];
  const targetDerivedAccount = wallet.accounts[activeTarget.coinKey] || accountEntries[0];

  const loadTargetRpcBalance = useCallback(async () => {
    if (!targetDerivedAccount?.address) return;
    setIsLoadingRpc(true);
    try {
      const res = await fetchLiveRpcBalance(
        activeTarget.ticker,
        activeTarget.coinKey,
        targetDerivedAccount.address,
        activeTarget.rpcEndpoint
      );
      setRpcInfo(res);
    } finally {
      setIsLoadingRpc(false);
    }
  }, [activeTarget, targetDerivedAccount]);

  useEffect(() => {
    void loadTargetRpcBalance();
  }, [loadTargetRpcBalance]);

  // Broadcast Form
  const [destAddress, setDestAddress] = useState('');
  const [addressValid, setAddressValid] = useState(true);
  const [sendAmount, setSendAmount] = useState('');
  const [sendPin, setSendPin] = useState('');
  const [sendFeedback, setSendFeedback] = useState<{
    type: 'ok' | 'warn' | 'err';
    text: string;
    record?: PersistentTransferRecord;
  } | null>(null);
  const [isSending, setIsSending] = useState(false);

  // Seed Reveal
  const [seedPin, setSeedPin] = useState('');
  const [revealedSeed, setRevealedSeed] = useState<string | null>(null);
  const [seedError, setSeedError] = useState('');

  useEffect(() => {
    let active = true;
    if (!destAddress.trim()) {
      setAddressValid(true);
      return;
    }
    validateAddressWithWalletCore(activeTarget.coinKey, destAddress).then((ok) => {
      if (active) setAddressValid(ok);
    });
    return () => {
      active = false;
    };
  }, [destAddress, activeTarget.coinKey]);

  const handleCopy = async (text: string, id: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(id);
    window.setTimeout(() => setCopiedKey(''), 1800);
  };

  const handleDownloadBackup = () => {
    try {
      const jsonStr = onExportBackup();
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ecominer-trustcore-backup-${wallet.walletId}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // handled silently
    }
  };

  const handleRevealSeed = async (e: React.FormEvent) => {
    e.preventDefault();
    setSeedError('');
    try {
      const phrase = await onRevealMnemonic(seedPin);
      setRevealedSeed(phrase);
      setSeedPin('');
    } catch (err: unknown) {
      setSeedError(err instanceof Error ? err.message : 'رمز عبور نادرست است.');
    }
  };

  const handleBroadcastSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendFeedback(null);
    setIsSending(true);
    try {
      const record = await onSignAndBroadcast({
        ticker: activeTarget.ticker,
        coinKey: activeTarget.coinKey,
        toAddress: destAddress.trim(),
        amountEthOrCoin: sendAmount,
        pinConfirm: sendPin,
        chainId: activeTarget.chainId,
        rpcEndpoint: activeTarget.rpcEndpoint,
        networkLayer: activeTarget.networkLayer,
      });

      onRefreshLedger();
      if (record.status === 'BROADCASTED') {
        setSendFeedback({
          type: 'ok',
          text: `تراکنش با هسته Trust Wallet Core امضا و در شبکه ${activeTarget.networkLayer} پخش شد.`,
          record,
        });
      } else {
        setSendFeedback({
          type: 'warn',
          text: record.errorMessage || `وضعیت تراکنش: ${record.status}`,
          record,
        });
      }
      setSendPin('');
    } catch (err: unknown) {
      setSendFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'خطا در امضا یا پخش تراکنش',
      });
    } finally {
      setIsSending(false);
    }
  };

  const qrMatrix = useMemo(
    () => buildQrMatrix(selectedDerivedAccount?.address || '0x0', 21),
    [selectedDerivedAccount?.address]
  );

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left 7 Cols: Trust Wallet Core Accounts & Live RPC Balance */}
        <div className="xl:col-span-7 bg-[#131C31] border border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800 pb-4">
            <div>
              <div className="text-xs text-slate-400">
                {wallet.label} · موتور <span className="font-mono text-blue-300">{wallet.coreEngine}</span>
              </div>
              <div className="text-xs text-slate-500 font-mono mt-1">
                Wallet ID: {wallet.walletId}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowReceiveModal(true)}
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
              >
                <ArrowDownLeft size={15} />
                دریافت / QR
              </button>
              <button
                type="button"
                onClick={onLockWallet}
                className="px-3.5 py-2 bg-[#0B1120] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
              >
                <Lock size={14} />
                قفل کیف پول
              </button>
            </div>
          </div>

          {/* Live On-Chain RPC Balance Inspector */}
          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-4 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-slate-400">استعلام زنده موجودی آن‌چین ({activeTarget.label})</span>
              <button
                type="button"
                onClick={() => void loadTargetRpcBalance()}
                disabled={isLoadingRpc}
                className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 whitespace-nowrap"
              >
                <RefreshCw size={13} className={isLoadingRpc ? 'animate-spin' : ''} />
                به‌روزرسانی RPC
              </button>
            </div>
            <div className="text-3xl font-bold font-mono tabular-nums text-emerald-400" dir="ltr">
              {rpcInfo?.balanceFormatted || '0.000000'}{' '}
              <span className="text-sm font-normal text-slate-400">{activeTarget.ticker}</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[11px] font-mono text-slate-400" dir="ltr">
              <span>Layer: {rpcInfo?.networkLayer || activeTarget.networkLayer}</span>
              <span>Source: {rpcInfo?.source || 'RPC'}</span>
              {rpcInfo?.nonce !== undefined && <span>Nonce: {rpcInfo.nonce}</span>}
            </div>
          </div>

          {/* Trust Core Derived Addresses */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-medium">آدرس‌های مشتق‌شده رسمی (Trust Wallet Core BIP-44/84)</span>
              <span className="text-emerald-400 flex items-center gap-1">
                <ShieldCheck size={14} />
                امضای کلید محلی
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {accountEntries.map((acc) => (
                <button
                  key={acc.coinKey}
                  type="button"
                  onClick={() => {
                    setSelectedCoinKey(acc.coinKey);
                    const matchedCoin = coins.find((c) => c.walletCoreCoinKey === acc.coinKey);
                    if (matchedCoin) {
                      onSelectCoin(matchedCoin);
                      setSelectedTargetId(`main-${matchedCoin.ticker}`);
                    }
                  }}
                  className={`px-2.5 py-1.5 text-xs rounded-md border font-mono transition-colors whitespace-nowrap ${
                    selectedCoinKey === acc.coinKey
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : 'bg-[#0B1120] border-slate-800 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {acc.ticker}
                </button>
              ))}
            </div>

            <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono" dir="ltr">
                <span>{selectedDerivedAccount.label}</span>
                <span>{selectedDerivedAccount.derivationPath}</span>
              </div>
              <div className="flex items-center justify-between gap-3">
                <span className="font-mono text-xs text-slate-200 truncate" dir="ltr">
                  {selectedDerivedAccount.address}
                </span>
                <button
                  type="button"
                  onClick={() => handleCopy(selectedDerivedAccount.address, 'chain-addr')}
                  className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 shrink-0 whitespace-nowrap"
                >
                  {copiedKey === 'chain-addr' ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  {copiedKey === 'chain-addr' ? 'کپی شد' : 'کپی'}
                </button>
              </div>
            </div>
          </div>

          {/* All Derived Accounts Table */}
          <div className="max-h-56 overflow-y-auto divide-y divide-slate-800/70 border border-slate-800 rounded-lg bg-[#0B1120]">
            {accountEntries.map((acc) => (
              <div
                key={acc.coinKey}
                onClick={() => setSelectedCoinKey(acc.coinKey)}
                className="px-4 py-2.5 flex items-center justify-between gap-3 hover:bg-slate-800/40 cursor-pointer text-xs"
              >
                <div className="shrink-0">
                  <span className="font-semibold text-white font-mono">{acc.ticker}</span>
                  <span className="text-slate-500 mr-2 text-[11px]">{acc.derivationPath}</span>
                </div>
                <div className="font-mono text-[11px] text-slate-300 truncate" dir="ltr">
                  {acc.address}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right 5 Cols: Real Signing + RPC Broadcast & Backup */}
        <div className="xl:col-span-5 space-y-6">
          <form
            onSubmit={handleBroadcastSubmit}
            className="bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <ArrowUpRight size={17} className="text-blue-400" />
                <h3 className="text-sm font-semibold text-white">امضا و پخش واقعی تراکنش (RPC Broadcast)</h3>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">شبکه و لایه انتقال (Mainnet / Testnet)</label>
              <select
                value={selectedTargetId}
                onChange={(e) => setSelectedTargetId(e.target.value)}
                className="w-full bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2.5 text-xs text-white outline-none"
              >
                {sendTargets.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs text-slate-400 mb-1">
                آدرس گیرنده (اعتبارسنجی با Trust Wallet Core)
              </label>
              <input
                type="text"
                dir="ltr"
                value={destAddress}
                onChange={(e) => setDestAddress(e.target.value)}
                placeholder={activeTarget.coinKey === 'ethereum' || activeTarget.coinKey === 'ethereumClassic' || activeTarget.coinKey === 'confluxeSpace' ? '0x...' : 'آدرس معتبر شبکه...'}
                className={`w-full bg-[#0B1120] border rounded-lg px-3 py-2.5 text-xs font-mono text-white outline-none ${
                  addressValid ? 'border-slate-700 focus:border-blue-500' : 'border-red-500'
                }`}
              />
              {!addressValid && (
                <p className="text-[11px] text-red-400 mt-1">
                  آدرس واردشده توسط کتابخانه رسمی Trust Wallet Core نامعتبر تشخیص داده شد.
                </p>
              )}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1">مقدار ({activeTarget.ticker})</label>
                <input
                  type="number"
                  step="any"
                  dir="ltr"
                  value={sendAmount}
                  onChange={(e) => setSendAmount(e.target.value)}
                  placeholder="0.001"
                  className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2.5 text-xs font-mono text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">رمز تایید کیف پول</label>
                <input
                  type="password"
                  value={sendPin}
                  onChange={(e) => setSendPin(e.target.value)}
                  placeholder="PIN"
                  className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2.5 text-xs font-mono text-white outline-none"
                />
              </div>
            </div>

            {sendFeedback && (
              <div
                className={`text-xs rounded-lg px-3 py-2.5 border space-y-1 ${
                  sendFeedback.type === 'ok'
                    ? 'bg-emerald-950/40 border-emerald-800 text-emerald-300'
                    : sendFeedback.type === 'warn'
                    ? 'bg-amber-950/40 border-amber-800 text-amber-300'
                    : 'bg-red-950/40 border-red-800 text-red-300'
                }`}
              >
                <div>{sendFeedback.text}</div>
                {sendFeedback.record && (
                  <div className="font-mono text-[10px] break-all opacity-80" dir="ltr">
                    TX: {sendFeedback.record.txHash}
                  </div>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={isSending || !addressValid}
              className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              {isSending ? 'در حال امضای AnySigner و پخش RPC...' : 'امضای واقعی Trust Core و پخش در شبکه'}
            </button>
          </form>

          {/* Backup & 12-Word Seed Reveal */}
          <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">پشتیبان‌گیری بین‌دستگاهی</h3>
              <button
                type="button"
                onClick={handleDownloadBackup}
                className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 whitespace-nowrap"
              >
                <Download size={14} />
                خروجی JSON
              </button>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              عبارت بازیابی ۱۲ کلمه‌ای شما استاندارد Trust Wallet بوده و در گوشی و تمامی سیستم‌ها قابل بازیابی است.
            </p>

            {revealedSeed ? (
              <div className="space-y-2.5">
                <div className="bg-[#0B1120] border border-amber-800/60 rounded-lg p-3 text-xs font-mono text-amber-200 leading-relaxed" dir="ltr">
                  {revealedSeed}
                </div>
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => handleCopy(revealedSeed, 'seed')}
                    className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1"
                  >
                    {copiedKey === 'seed' ? <Check size={13} /> : <Copy size={13} />}
                    {copiedKey === 'seed' ? 'کپی شد' : 'کپی ۱۲ کلمه'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRevealedSeed(null)}
                    className="text-xs text-slate-400 hover:text-slate-200 flex items-center gap-1"
                  >
                    <EyeOff size={13} />
                    مخفی کردن
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleRevealSeed} className="flex gap-2">
                <input
                  type="password"
                  value={seedPin}
                  onChange={(e) => setSeedPin(e.target.value)}
                  placeholder="رمز عبور برای نمایش ۱۲ کلمه..."
                  className="flex-1 bg-[#0B1120] border border-slate-700 rounded-lg px-3 py-2 text-xs text-white outline-none font-mono"
                />
                <button
                  type="submit"
                  className="px-3.5 py-2 bg-[#0B1120] hover:bg-slate-800 border border-slate-700 text-xs text-slate-200 rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Eye size={14} />
                  نمایش سید
                </button>
              </form>
            )}
            {seedError && <p className="text-[11px] text-red-400">{seedError}</p>}
          </div>
        </div>
      </div>

      {/* Persistent Transfers & Network Layers */}
      <div className="bg-[#131C31] border border-slate-800 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <History size={16} className="text-blue-400" />
            <h3 className="text-sm font-semibold text-white">تراکنش‌ها و لایه‌های انتقال ثبت‌شده در سرور ({transfers.length})</h3>
          </div>
        </div>

        <div className="overflow-x-auto max-h-80">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#0B1120] text-slate-400 border-b border-slate-800">
              <tr>
                <th className="py-2.5 px-4 font-medium">ارز / لایه شبکه</th>
                <th className="py-2.5 px-3 font-medium">گیرنده</th>
                <th className="py-2.5 px-3 font-medium">هش تراکنش (TXID)</th>
                <th className="py-2.5 px-3 font-medium text-left">مقدار</th>
                <th className="py-2.5 px-3 font-medium">وضعیت پخش</th>
                <th className="py-2.5 px-4 font-medium text-left">زمان</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {transfers.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500">
                    هنوز تراکنش امضاشده‌ای در دفتر کل دائمی سرور ثبت نشده است.
                  </td>
                </tr>
              )}
              {transfers.map((tx) => (
                <tr key={tx.id} className="hover:bg-slate-800/30">
                  <td className="py-2.5 px-4">
                    <div className="font-semibold text-white">{tx.ticker}</div>
                    <div className="text-[11px] text-slate-400 font-mono">{tx.networkLayer}</div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300" dir="ltr">
                    {tx.toAddress.slice(0, 14)}...
                  </td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-blue-300" dir="ltr">
                    {tx.txHash.slice(0, 16)}...
                  </td>
                  <td className="py-2.5 px-3 font-mono tabular-nums text-slate-200 text-left" dir="ltr">
                    {tx.amount} {tx.ticker}
                  </td>
                  <td className="py-2.5 px-3 text-[11px] font-mono">
                    <span
                      className={
                        tx.status === 'BROADCASTED'
                          ? 'text-emerald-400'
                          : tx.status === 'FAILED'
                          ? 'text-red-400'
                          : 'text-amber-400'
                      }
                    >
                      {tx.status}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 text-left">
                    {new Date(tx.timestamp).toLocaleTimeString('fa-IR')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Receive QR Modal */}
      {showReceiveModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#131C31] border border-slate-700 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <h3 className="text-sm font-bold text-white">دریافت {selectedDerivedAccount.label}</h3>
              <button
                type="button"
                onClick={() => setShowReceiveModal(false)}
                className="text-slate-400 hover:text-white"
              >
                <X size={18} />
              </button>
            </div>

            <div className="bg-white p-4 rounded-lg w-48 h-48 mx-auto flex items-center justify-center">
              <svg viewBox="0 0 21 21" className="w-full h-full">
                {qrMatrix.map((row, r) =>
                  row.map(
                    (cell, c) =>
                      cell && <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#0B1120" />
                  )
                )}
              </svg>
            </div>

            <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-200 break-all text-center" dir="ltr">
              {selectedDerivedAccount.address}
            </div>

            <button
              type="button"
              onClick={() => handleCopy(selectedDerivedAccount.address, 'qr-copy')}
              className="w-full py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2"
            >
              {copiedKey === 'qr-copy' ? <Check size={14} /> : <Copy size={14} />}
              {copiedKey === 'qr-copy' ? 'آدرس کپی شد' : 'کپی آدرس دریافت'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default WalletHub;
