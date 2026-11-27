import React, { useMemo, useState } from 'react';
import { Crosshair, Play, Square, Layers, Award, ArrowUpDown, Cpu } from 'lucide-react';
import {
  BlockTemplate,
  CoinInfo,
  MempoolTransaction,
  MinerStatus,
  MiningMode,
  MiningStats,
  SoloSolveRecord,
  SoloTargetMode,
} from '../types';

interface SoloTxHunterProps {
  activeCoin: CoinInfo;
  status: MinerStatus;
  stats: MiningStats;
  wsConnected: boolean;
  mempool: MempoolTransaction[];
  blockTemplate: BlockTemplate | null;
  soloTargetMode: SoloTargetMode;
  onSoloTargetModeChange: (mode: SoloTargetMode) => void;
  selectedTx: MempoolTransaction | null;
  onSelectTx: (tx: MempoolTransaction) => void;
  soloSolves: SoloSolveRecord[];
  onStartSolo: (mode: MiningMode) => void;
  onStopMining: () => void;
}

const SoloTxHunter: React.FC<SoloTxHunterProps> = ({
  activeCoin,
  status,
  stats,
  wsConnected,
  mempool,
  blockTemplate,
  soloTargetMode,
  onSoloTargetModeChange,
  selectedTx,
  onSelectTx,
  soloSolves,
  onStartSolo,
  onStopMining,
}) => {
  const [sortByFee, setSortByFee] = useState(true);
  const isSoloRunning = status === 'SOLO_HUNTING' || status === 'CONNECTING';

  const sortedMempool = useMemo(() => {
    const list = [...mempool];
    if (sortByFee) {
      list.sort((a, b) => b.priorityScore - a.priorityScore || b.fee - a.fee);
    }
    return list;
  }, [mempool, sortByFee]);

  return (
    <div className="space-y-6">
      <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Crosshair size={18} className="text-emerald-400" />
            <h2 className="text-lg font-bold text-white">ماژول نود مستقل و شکار تراکنش زنده ({activeCoin.ticker})</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            اتصال مستقیم به نود و ممپول زنده شبکه بدون استخر واسط (۰٪ کارمزد استخر)؛ هدف‌گذاری روی کل قالب بلاک کاندیدا یا تراکنش‌های پرکارمزد ممپول.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => onSoloTargetModeChange('FULL_BLOCK')}
              className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                soloTargetMode === 'FULL_BLOCK'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              حل کل بلاک مستقل
            </button>
            <button
              type="button"
              onClick={() => onSoloTargetModeChange('TX_BOUNTY')}
              className={`px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                soloTargetMode === 'TX_BOUNTY'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              شکار تک‌تراکنش ممپول
            </button>
          </div>

          {isSoloRunning ? (
            <button
              type="button"
              onClick={onStopMining}
              className="px-4 py-2.5 bg-red-600/15 hover:bg-red-600/25 border border-red-500/50 text-red-400 text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap"
            >
              <Square size={14} fill="currentColor" />
              توقف نود مستقل
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onStartSolo('SOLO_NODE')}
              className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg flex items-center gap-2 whitespace-nowrap"
            >
              <Play size={14} fill="currentColor" />
              {soloTargetMode === 'FULL_BLOCK'
                ? `شروع حل بلاک مستقل ${activeCoin.ticker}`
                : 'شروع هدف‌گذاری تراکنش'}
            </button>
          )}
        </div>
      </div>

      {/* Block Template & Selected TX Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-6 bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Layers size={16} className="text-blue-400" />
              <h3 className="text-sm font-semibold text-white">قالب بلاک کاندیدا (Live Node Feed)</h3>
            </div>
            <span className="text-[11px] text-slate-400 font-mono" dir="ltr">
              {blockTemplate?.sourceName || (wsConnected ? 'Syncing...' : 'Offline')}
            </span>
          </div>

          {blockTemplate ? (
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
                <div className="text-slate-400">ارتفاع بلاک بعدی (Height)</div>
                <div className="font-mono tabular-nums text-base font-bold text-white mt-1" dir="ltr">
                  #{blockTemplate.height.toLocaleString('en-US')}
                </div>
              </div>
              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3">
                <div className="text-slate-400">پاداش شبکه (Subsidy + Fees)</div>
                <div className="font-mono tabular-nums text-base font-bold text-emerald-400 mt-1" dir="ltr">
                  {blockTemplate.totalReward.toFixed(4)} {blockTemplate.ticker}
                </div>
              </div>
              <div className="col-span-2 bg-[#0B1120] border border-slate-800 rounded-lg p-3 space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-slate-400">ریشه مرکل (Merkle Root)</span>
                  <span className="text-slate-400 font-mono tabular-nums">{blockTemplate.txCount} تراکنش زنده</span>
                </div>
                <div className="font-mono text-[11px] text-blue-300 truncate" dir="ltr">
                  {blockTemplate.merkleRoot}
                </div>
                <div className="text-slate-500 pt-1">هش بلاک قبلی (PrevHash)</div>
                <div className="font-mono text-[11px] text-slate-400 truncate" dir="ltr">
                  {blockTemplate.prevHash}
                </div>
              </div>
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-slate-500">
              در انتظار دریافت داده زنده بلاک از شبکه عمومی...
            </div>
          )}
        </div>

        <div className="xl:col-span-6 bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-800 pb-3">
            <div className="flex items-center gap-2">
              <Cpu size={16} className="text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">تراکنش انتخاب‌شده و توان سخت‌افزار</h3>
            </div>
            <span className="font-mono tabular-nums text-xs text-blue-400" dir="ltr">
              {stats.totalHashRate.toLocaleString('en-US')} H/s
            </span>
          </div>

          {selectedTx ? (
            <div className="space-y-3 text-xs">
              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-slate-400">شناسه تراکنش زنده (TXID)</span>
                  <span className="font-mono tabular-nums text-emerald-400">
                    اولویت: {selectedTx.priorityScore}/100
                  </span>
                </div>
                <div className="font-mono text-[11px] text-white truncate" dir="ltr">
                  {selectedTx.txid}
                </div>
                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-800/80">
                  <div>
                    <div className="text-slate-500">کارمزد واقعی</div>
                    <div className="font-mono tabular-nums text-emerald-400 font-semibold mt-0.5" dir="ltr">
                      {selectedTx.fee} {selectedTx.ticker}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">نرخ کارمزد</div>
                    <div className="font-mono tabular-nums text-slate-200 mt-0.5" dir="ltr">
                      {selectedTx.feeRate} sat/vB
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">حجم تراکنش</div>
                    <div className="font-mono tabular-nums text-slate-200 font-semibold mt-0.5" dir="ltr">
                      {selectedTx.sizeBytes} B
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-400 px-1">
                <span>منبع داده: {selectedTx.network}</span>
                <span>کاندیداهای ثبت‌شده: {soloSolves.length}</span>
              </div>
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-slate-500">
              تراکنش زنده برای شبکه {activeCoin.ticker} در جدول زیر لیست می‌شود (برای بلاکچین‌های DAG مانند KAS قالب بلاک مستقیم رصد می‌شود).
            </div>
          )}
        </div>
      </div>

      {/* Live Mempool Queue & Candidate Nonces */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 bg-[#131C31] border border-slate-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">تراکنش‌های زنده ممپول و آخرین بلاک</h3>
            <button
              type="button"
              onClick={() => setSortByFee(!sortByFee)}
              className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 whitespace-nowrap"
            >
              <ArrowUpDown size={13} />
              {sortByFee ? 'مرتب‌سازی: بیشترین کارمزد' : 'مرتب‌سازی: زمانی'}
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#0B1120] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-2.5 px-4 font-medium">شناسه تراکنش (TXID)</th>
                  <th className="py-2.5 px-3 font-medium text-left">مبلغ</th>
                  <th className="py-2.5 px-3 font-medium text-left">کارمزد</th>
                  <th className="py-2.5 px-3 font-medium text-left">نرخ کارمزد</th>
                  <th className="py-2.5 px-3 font-medium text-left">اولویت</th>
                  <th className="py-2.5 px-4 font-medium text-left">هدف‌گذاری</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {sortedMempool.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      در حال همگام‌سازی داده زنده با نود {activeCoin.ticker}...
                    </td>
                  </tr>
                )}
                {sortedMempool.map((tx) => {
                  const isTarget = selectedTx?.txid === tx.txid;
                  return (
                    <tr
                      key={tx.txid}
                      onClick={() => {
                        onSelectTx(tx);
                        onSoloTargetModeChange('TX_BOUNTY');
                      }}
                      className={`cursor-pointer transition-colors ${
                        isTarget ? 'bg-blue-600/15' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono text-[11px] text-slate-300" dir="ltr">
                        {tx.txid.slice(0, 14)}...
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-200 text-left" dir="ltr">
                        {tx.amount} {tx.ticker}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-emerald-400 text-left" dir="ltr">
                        {tx.fee}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-300 text-left" dir="ltr">
                        {tx.feeRate}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-left">
                        <span className={tx.priorityScore >= 70 ? 'text-amber-400 font-semibold' : 'text-slate-400'}>
                          {tx.priorityScore}%
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-left">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectTx(tx);
                            onSoloTargetModeChange('TX_BOUNTY');
                            if (!isSoloRunning) onStartSolo('SOLO_NODE');
                          }}
                          className="text-[11px] text-blue-400 hover:text-blue-300 whitespace-nowrap"
                        >
                          {isTarget ? 'هدف فعال' : 'شکار تراکنش'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-4 bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-800 pb-3">
            <Award size={16} className="text-amber-400" />
            <h3 className="text-sm font-semibold text-white">هش‌ها و نانس‌های کاندیدای یافت‌شده</h3>
          </div>
          <div className="space-y-2.5 max-h-80 overflow-y-auto">
            {soloSolves.length === 0 && (
              <p className="text-xs text-slate-500 text-center py-8">
                هنوز نانس کاندیدایی با پیشوند صفر در سخت‌افزار شما یافت نشده است. هر نانس معتبر با ۱۶ بیت صفر اولیه در اینجا و گزارش سرور ثبت می‌شود.
              </p>
            )}
            {soloSolves.map((item) => (
              <div key={item.id} className="bg-[#0B1120] border border-slate-800 rounded-lg p-3 space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-white">
                    {item.mode === 'FULL_BLOCK' ? `قالب بلاک #${item.reference}` : `TX ${item.reference.slice(0, 10)}...`}
                  </span>
                  <span className="font-mono text-emerald-400">{item.ticker}</span>
                </div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono" dir="ltr">
                  <span>Nonce: {item.nonce}</span>
                  <span>{item.hash.slice(0, 14)}...</span>
                </div>
                <div className="text-[10px] text-slate-500 font-mono">
                  {new Date(item.timestamp).toLocaleTimeString('fa-IR')}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default SoloTxHunter;
