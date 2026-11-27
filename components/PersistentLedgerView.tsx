import React, { useState } from 'react';
import { Database, Download, RefreshCw, Activity, ArrowRightLeft, Terminal, Cpu } from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { ServerLedgerData } from '../types';

interface PersistentLedgerViewProps {
  ledger: ServerLedgerData;
  isLoading: boolean;
  onRefresh: () => void;
}

const PersistentLedgerView: React.FC<PersistentLedgerViewProps> = ({
  ledger,
  isLoading,
  onRefresh,
}) => {
  const [activeTab, setActiveTab] = useState<'SESSIONS' | 'TRANSFERS' | 'LOGS' | 'HASHRATE'>('SESSIONS');

  const chartPoints = ledger.hashrateHistory.slice(-40).map((item) => ({
    time: new Date(item.timestamp).toLocaleTimeString('fa-IR', { hour12: false }),
    total: item.totalHashRate,
    cpu: item.cpuHashRate,
    gpu: item.gpuHashRate,
  }));

  return (
    <div className="space-y-6">
      {/* Header & Summary Strip */}
      <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <Database size={18} className="text-blue-400" />
            <h2 className="text-lg font-bold text-white">دفتر کل دائمی سرور: تراکنش‌ها، لاگ‌ها، هش‌ریت و لایه‌های انتقال</h2>
          </div>
          <p className="text-xs text-slate-400 mt-1">
            تمامی جلسات استخراج، لاگ‌های واقعی Stratum/RPC، هش‌ریت سخت‌افزاری و تراکنش‌های امضاشده به صورت دائمی در دیسک سرور ذخیره می‌شوند.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="px-3.5 py-2 bg-[#0B1120] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
            به‌روزرسانی
          </button>
          <a
            href="/api/ledger/export"
            download="ecominer-ledger-export.json"
            className="px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download size={14} />
            خروجی کامل JSON
          </a>
        </div>
      </div>

      {/* 4 KPI Counters */}
      <div className="grid grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#131C31] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">جلسات استخراج ثبت‌شده</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-white mt-1.5">
            {ledger.sessions.length}
          </div>
        </div>
        <div className="bg-[#131C31] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">تبادلات و لایه‌های انتقال</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400 mt-1.5">
            {ledger.transfers.length}
          </div>
        </div>
        <div className="bg-[#131C31] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">رویدادها و لاگ‌های دائمی</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-blue-400 mt-1.5">
            {ledger.logs.length}
          </div>
        </div>
        <div className="bg-[#131C31] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">نمونه‌های هش‌ریت ذخیره‌شده</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-400 mt-1.5">
            {ledger.hashrateHistory.length}
          </div>
        </div>
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 bg-[#131C31] border border-slate-800 rounded-lg">
        <button
          type="button"
          onClick={() => setActiveTab('SESSIONS')}
          className={`px-3.5 py-2 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'SESSIONS' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Cpu size={14} />
          جلسات استخراج ({ledger.sessions.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('TRANSFERS')}
          className={`px-3.5 py-2 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'TRANSFERS' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <ArrowRightLeft size={14} />
          تبادلات و لایه‌های انتقال ({ledger.transfers.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('LOGS')}
          className={`px-3.5 py-2 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'LOGS' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Terminal size={14} />
          لاگ‌های Stratum و RPC ({ledger.logs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('HASHRATE')}
          className={`px-3.5 py-2 text-xs font-medium rounded-md flex items-center gap-1.5 whitespace-nowrap ${
            activeTab === 'HASHRATE' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Activity size={14} />
          تاریخچه هش‌ریت واقعی
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'SESSIONS' && (
        <div className="bg-[#131C31] border border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#0B1120] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-medium">ارز / الگوریتم</th>
                  <th className="py-3 px-3 font-medium">حالت / سخت‌افزار</th>
                  <th className="py-3 px-3 font-medium">آدرس استخر / نود</th>
                  <th className="py-3 px-3 font-medium text-left">کل هش‌ها</th>
                  <th className="py-3 px-3 font-medium text-left">میانگین H/s</th>
                  <th className="py-3 px-3 font-medium text-left">Shares</th>
                  <th className="py-3 px-4 font-medium text-left">زمان شروع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {ledger.sessions.length === 0 && (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-slate-500">
                      هنوز جلسه استخراجی ثبت نشده است.
                    </td>
                  </tr>
                )}
                {ledger.sessions.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <span className="font-semibold text-white font-mono">{s.ticker}</span>{' '}
                      <span className="text-slate-400 font-mono text-[11px]">({s.algorithm})</span>
                    </td>
                    <td className="py-3 px-3 font-mono text-slate-300">
                      {s.mode} · {s.hardwareMode}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-400" dir="ltr">
                      {s.targetEndpoint}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-white text-left" dir="ltr">
                      {s.totalHashes.toLocaleString('en-US')}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-emerald-400 text-left" dir="ltr">
                      {s.avgTotalHashRate.toLocaleString('en-US')}
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-slate-300 text-left" dir="ltr">
                      {s.acceptedShares}/{s.rejectedShares}
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 text-left">
                      {new Date(s.startedAt).toLocaleString('fa-IR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'TRANSFERS' && (
        <div className="bg-[#131C31] border border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#0B1120] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-medium">ارز و لایه انتقال</th>
                  <th className="py-3 px-3 font-medium">مبدا / مقصد</th>
                  <th className="py-3 px-3 font-medium">هش و Raw Hex</th>
                  <th className="py-3 px-3 font-medium text-left">مقدار</th>
                  <th className="py-3 px-3 font-medium">وضعیت</th>
                  <th className="py-3 px-4 font-medium text-left">زمان</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {ledger.transfers.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      هنوز انتقال یا امضای تراکنشی در سرور ذخیره نشده است.
                    </td>
                  </tr>
                )}
                {ledger.transfers.map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-800/30">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-white">{tr.ticker}</div>
                      <div className="text-[11px] font-mono text-blue-300">{tr.networkLayer}</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-300" dir="ltr">
                      <div>From: {tr.fromAddress.slice(0, 12)}...</div>
                      <div>To: {tr.toAddress.slice(0, 12)}...</div>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-400" dir="ltr">
                      <div className="text-white">Hash: {tr.txHash.slice(0, 16)}...</div>
                      <div>Raw: {tr.rawSignedHex.slice(0, 18)}...</div>
                    </td>
                    <td className="py-3 px-3 font-mono tabular-nums text-emerald-400 text-left" dir="ltr">
                      {tr.amount} {tr.ticker}
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px]">
                      <span
                        className={
                          tr.status === 'BROADCASTED'
                            ? 'text-emerald-400'
                            : tr.status === 'FAILED'
                            ? 'text-red-400'
                            : 'text-amber-400'
                        }
                      >
                        {tr.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-slate-500 text-left">
                      {new Date(tr.timestamp).toLocaleString('fa-IR')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === 'LOGS' && (
        <div className="bg-[#080D18] border border-slate-800 rounded-xl p-4">
          <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-800/60 font-mono text-xs">
            {ledger.logs.length === 0 && (
              <div className="py-10 text-center text-slate-500">لاگی در فایل سرور ثبت نشده است.</div>
            )}
            {ledger.logs.map((log) => (
              <div key={log.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="px-2 py-0.5 rounded bg-[#131C31] border border-slate-700 text-[10px] text-blue-300">
                    {log.category}
                  </span>
                  <span
                    className={
                      log.level === 'SUCCESS'
                        ? 'text-emerald-400'
                        : log.level === 'ERROR'
                        ? 'text-red-400'
                        : log.level === 'WARN'
                        ? 'text-amber-400'
                        : 'text-slate-300'
                    }
                  >
                    {log.message}
                  </span>
                </div>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {new Date(log.timestamp).toLocaleString('fa-IR')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {activeTab === 'HASHRATE' && (
        <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4">
          <h3 className="text-sm font-semibold text-white">تاریخچه ثبت‌شده نرخ هش سخت‌افزار (سرور)</h3>
          {chartPoints.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              هنوز نمونه نرخ هش در دفتر کل سرور ذخیره نشده است. با شروع استخراج، هر ۵ ثانیه یک نمونه واقعی ثبت می‌شود.
            </div>
          ) : (
            <div className="h-64 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartPoints}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                  <XAxis dataKey="time" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={11} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0B1120',
                      borderColor: '#334155',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Area type="monotone" dataKey="total" stroke="#16A34A" fill="#16A34A" fillOpacity={0.2} name="Total H/s" />
                  <Area type="monotone" dataKey="cpu" stroke="#2563EB" fill="#2563EB" fillOpacity={0.15} name="CPU H/s" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default PersistentLedgerView;
