import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  Cpu,
  Play,
  Square,
  Copy,
  Check,
  Zap,
  Server,
  Wallet as WalletIcon,
  Sliders,
  HardDrive,
  RefreshCw,
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import {
  CoinInfo,
  DeviceCapabilities,
  HardwareMode,
  MinerStatus,
  MiningMode,
  MiningStats,
  PoolInfo,
  PowerProfile,
  PreListingToken,
  StratumLiveState,
  WalletAccount,
} from '../types';
import { fetchLiveRpcBalance, RpcBalanceResult } from '../services/geminiService';

interface MiningConsoleProps {
  activeCoin: CoinInfo;
  activePreListing: PreListingToken | null;
  wallet: WalletAccount;
  status: MinerStatus;
  stats: MiningStats;
  stratumState: StratumLiveState;
  hardwareMode: HardwareMode;
  onHardwareModeChange: (mode: HardwareMode) => void;
  powerProfile: PowerProfile;
  onApplyProfile: (profile: PowerProfile) => void;
  miningMode: MiningMode;
  selectedPool: PoolInfo | null;
  cpuLimit: number;
  onCpuLimitChange: (val: number) => void;
  gpuLimit: number;
  onGpuLimitChange: (val: number) => void;
  threadCount: number;
  onThreadCountChange: (val: number) => void;
  capabilities: DeviceCapabilities;
  logs: string[];
  wsConnected: boolean;
  onStartMining: (overrideMode?: MiningMode) => void;
  onStopMining: () => void;
  onNavigateCoins: () => void;
  onNavigateSolo: () => void;
  onNavigateWallet: () => void;
}

const MiningConsole: React.FC<MiningConsoleProps> = ({
  activeCoin,
  activePreListing,
  wallet,
  status,
  stats,
  stratumState,
  hardwareMode,
  onHardwareModeChange,
  powerProfile,
  onApplyProfile,
  miningMode,
  selectedPool,
  cpuLimit,
  onCpuLimitChange,
  gpuLimit,
  onGpuLimitChange,
  threadCount,
  onThreadCountChange,
  capabilities,
  logs,
  wsConnected,
  onStartMining,
  onStopMining,
  onNavigateCoins,
  onNavigateSolo,
  onNavigateWallet,
}) => {
  const [chartData, setChartData] = useState<{ time: string; cpu: number; gpu: number }[]>([]);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [rpcBalance, setRpcBalance] = useState<RpcBalanceResult | null>(null);
  const [loadingRpc, setLoadingRpc] = useState(false);

  const isRunning = status === 'RUNNING' || status === 'SOLO_HUNTING' || status === 'CONNECTING';
  const isPreListing = miningMode === 'PRE_LISTING' && activePreListing !== null;

  const targetTicker = isPreListing ? activePreListing.ticker : activeCoin.ticker;
  const targetName = isPreListing ? activePreListing.name : activeCoin.name;
  const targetAlgo = isPreListing ? activePreListing.algorithm : activeCoin.algorithm;
  const targetCoinKey = isPreListing ? activePreListing.walletCoreCoinKey : activeCoin.walletCoreCoinKey;
  const targetRpc = isPreListing ? activePreListing.rpcEndpoint : activeCoin.rpcEndpoint;

  const derivedAccount = wallet.accounts[targetCoinKey] || wallet.accounts.bitcoin;
  const workerAddress = derivedAccount?.address || '';

  const refreshRpcBalance = useCallback(async () => {
    if (!workerAddress) return;
    setLoadingRpc(true);
    try {
      const res = await fetchLiveRpcBalance(targetTicker, targetCoinKey, workerAddress, targetRpc);
      setRpcBalance(res);
    } finally {
      setLoadingRpc(false);
    }
  }, [targetTicker, targetCoinKey, workerAddress, targetRpc]);

  useEffect(() => {
    void refreshRpcBalance();
  }, [refreshRpcBalance]);

  useEffect(() => {
    if (status === 'RUNNING' || status === 'SOLO_HUNTING') {
      setChartData((prev) => {
        const next = [
          ...prev,
          {
            time: new Date().toLocaleTimeString('fa-IR', { hour12: false }),
            cpu: stats.cpuHashRate,
            gpu: stats.gpuHashRate,
          },
        ];
        return next.slice(-24);
      });
    }
  }, [stats.totalHashRate, stats.cpuHashRate, stats.gpuHashRate, status]);

  const handleCopyAddress = async () => {
    if (!workerAddress) return;
    await navigator.clipboard.writeText(workerAddress);
    setCopiedAddr(true);
    window.setTimeout(() => setCopiedAddr(false), 1800);
  };

  const formatDuration = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  const stratumStatusLabel = (() => {
    if (miningMode === 'SOLO_NODE') return 'نود مستقل RPC';
    switch (stratumState.state) {
      case 'AUTHORIZED':
        return 'متصل و احراز هویت شده';
      case 'SUBSCRIBED':
        return 'Subscribe شد';
      case 'TCP_CONNECTING':
        return 'در حال اتصال TCP...';
      case 'ERROR':
        return 'خطای استخر';
      default:
        return 'آماده اتصال';
    }
  })();

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-[#131C31] border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>نرخ هش واقعی سخت‌افزار</span>
            <Activity size={15} className="text-blue-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white" dir="ltr">
            {stats.totalHashRate.toLocaleString('en-US')}{' '}
            <span className="text-xs font-normal text-slate-400">H/s</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
            CPU: {stats.cpuHashRate.toLocaleString('en-US')} · GPU: {stats.gpuHashRate.toLocaleString('en-US')}
          </div>
        </div>

        <div className="bg-[#131C31] border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>وضعیت اتصال Stratum TCP</span>
            <Server size={15} className={stratumState.state === 'AUTHORIZED' ? 'text-emerald-400' : 'text-blue-400'} />
          </div>
          <div className="mt-2 text-base font-bold text-white truncate">
            {stratumStatusLabel}
          </div>
          <div className="mt-2 text-[11px] text-slate-400 font-mono tabular-nums truncate" dir="ltr">
            {stratumState.poolHost ? `${stratumState.poolHost}:${stratumState.poolPort}` : 'Idle'}{' '}
            {stratumState.latencyMs !== null ? `· ${stratumState.latencyMs}ms` : ''}
          </div>
        </div>

        <div className="bg-[#131C31] border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>بار پردازشی و دما</span>
            <Cpu size={15} className={stats.cpuLoad > 75 ? 'text-amber-500' : 'text-slate-400'} />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white" dir="ltr">
            {stats.cpuLoad}% <span className="text-xs font-normal text-slate-400">CPU</span> ·{' '}
            {stats.gpuLoad}% <span className="text-xs font-normal text-slate-400">GPU</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
            دما: ~{stats.estimatedTempC}°C · {stats.activeThreads} رشته · {stats.webGpuActive ? 'WebGPU فعال' : 'WebGPU غیرفعال'}
          </div>
        </div>

        <div className="bg-[#131C31] border border-slate-800 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>کل هش‌ها و سهام استخر</span>
            <Zap size={15} className="text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-white" dir="ltr">
            {stats.hashes.toLocaleString('en-US')}{' '}
            <span className="text-xs font-normal text-slate-400">H</span>
          </div>
          <div className="mt-1.5 text-[11px] text-slate-400 font-mono tabular-nums">
            تایید/رد: {stratumState.acceptedShares}/{stratumState.rejectedShares} · زمان: {formatDuration(stats.uptime)}
          </div>
        </div>
      </div>

      {/* Dual Dashboard & Wallet Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left/Main 8 Cols: Chart, Controls, Logs */}
        <div className="xl:col-span-8 space-y-6">
          {/* Live Chart */}
          <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-semibold text-white">نمودار زنده نرخ هش واقعی (H/s)</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {targetName} ({targetTicker}) · الگوریتم {targetAlgo} ·{' '}
                  {miningMode === 'SOLO_NODE'
                    ? 'نود مستقل بدون استخر'
                    : isPreListing
                    ? 'استخر تست‌نت / پیش‌عرضه'
                    : selectedPool?.name || 'استخر پیش‌فرض'}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-blue-500 inline-block" />
                  WebWorker CPU
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
                  WebGPU Shader
                </span>
              </div>
            </div>

            <div className="h-56 w-full" dir="ltr">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563EB" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#2563EB" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="gpuGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#16A34A" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#16A34A" stopOpacity={0} />
                    </linearGradient>
                  </defs>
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
                  <Area type="monotone" dataKey="cpu" stroke="#2563EB" strokeWidth={2} fill="url(#cpuGrad)" name="CPU H/s" />
                  <Area type="monotone" dataKey="gpu" stroke="#16A34A" strokeWidth={2} fill="url(#gpuGrad)" name="GPU H/s" />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Hardware Throttling & Controls */}
          <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="flex items-center gap-2">
                <Sliders size={17} className="text-blue-400" />
                <h2 className="text-base font-semibold text-white">تنظیم دقیق مصرف سخت‌افزار</h2>
              </div>
              <div className="flex items-center gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => onApplyProfile('MOBILE_SAFE')}
                  className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
                    powerProfile === 'MOBILE_SAFE'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  ایمن موبایل
                </button>
                <button
                  type="button"
                  onClick={() => onApplyProfile('BALANCED')}
                  className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
                    powerProfile === 'BALANCED'
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  متعادل
                </button>
                <button
                  type="button"
                  onClick={() => onApplyProfile('MAX_PERFORMANCE')}
                  className={`px-3 py-1.5 text-xs rounded-md transition-colors whitespace-nowrap ${
                    powerProfile === 'MAX_PERFORMANCE'
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  حداکثر توان
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(['CPU', 'GPU', 'HYBRID'] as HardwareMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  disabled={isRunning}
                  onClick={() => onHardwareModeChange(mode)}
                  className={`py-2.5 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60 ${
                    hardwareMode === mode
                      ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                      : 'bg-[#0B1120] border-slate-800 text-slate-400 hover:border-slate-700'
                  }`}
                >
                  {mode === 'CPU' && 'فقط CPU (سیستم ضعیف)'}
                  {mode === 'GPU' && 'فقط GPU / WebGPU'}
                  {mode === 'HYBRID' && 'هیبریدی CPU + GPU'}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <div>
                <div className="flex justify-between text-xs mb-2">
                  <span className="text-slate-300">سقف مصرف CPU</span>
                  <span className="font-mono tabular-nums text-blue-400 font-semibold">{cpuLimit}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={cpuLimit}
                  disabled={hardwareMode === 'GPU'}
                  onChange={(e) => onCpuLimitChange(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer disabled:opacity-40"
                />
                <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                  <span>۵٪ (خنک)</span>
                  <span>۵۰٪</span>
                  <span>۱۰۰٪</span>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-2">
                  <span className="text-slate-300">تعداد رشته‌های پردازنده</span>
                  <span className="font-mono tabular-nums text-blue-400 font-semibold">
                    {threadCount} / {capabilities.cpuCores}
                  </span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={capabilities.cpuCores}
                  step={1}
                  value={threadCount}
                  disabled={isRunning || hardwareMode === 'GPU'}
                  onChange={(e) => onThreadCountChange(Number(e.target.value))}
                  className="w-full accent-blue-600 cursor-pointer disabled:opacity-40"
                />
                <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                  <span>۱ هسته</span>
                  <span>نصف</span>
                  <span>همه هسته‌ها</span>
                </div>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-2">
                  <span className="text-slate-300">سقف شتاب‌دهنده GPU</span>
                  <span className="font-mono tabular-nums text-emerald-400 font-semibold">{gpuLimit}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  step={5}
                  value={gpuLimit}
                  disabled={hardwareMode === 'CPU'}
                  onChange={(e) => onGpuLimitChange(Number(e.target.value))}
                  className="w-full accent-emerald-600 cursor-pointer disabled:opacity-40"
                />
                <div className="flex justify-between text-[11px] text-slate-500 mt-1">
                  <span>۵٪</span>
                  <span>۵۰٪</span>
                  <span>۱۰۰٪</span>
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              {isRunning ? (
                <button
                  type="button"
                  onClick={onStopMining}
                  className="flex-1 py-3.5 px-5 bg-red-600/15 hover:bg-red-600/25 border border-red-500/50 text-red-400 font-semibold text-sm rounded-lg flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Square size={16} fill="currentColor" />
                  توقف موتور و ذخیره جلسه در سرور
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onStartMining()}
                  className="flex-1 py-3.5 px-5 bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm rounded-lg flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Play size={16} fill="currentColor" />
                  شروع استخراج واقعی {targetTicker} ({targetAlgo})
                </button>
              )}

              <button
                type="button"
                onClick={onNavigateSolo}
                className="py-3.5 px-4 bg-[#0B1120] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
              >
                نود مستقل (بدون استخر)
              </button>
            </div>
          </div>

          {/* Terminal Log Output */}
          <div className="bg-[#080D18] border border-slate-800 rounded-xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400 border-b border-slate-800/80 pb-2.5 mb-3">
              <span>گزارش زنده Stratum و موتور سخت‌افزار</span>
              <span className="font-mono tabular-nums text-[11px]">
                WS Relay: {wsConnected ? 'ONLINE' : 'OFFLINE'} · {status}
              </span>
            </div>
            <div className="h-44 overflow-y-auto font-mono text-xs space-y-1.5" dir="ltr">
              {logs.length === 0 && (
                <p className="text-slate-500 text-right" dir="rtl">
                  سیستم آماده است. ارز Top-100 یا توکن پیش‌عرضه را انتخاب کرده و اتصال واقعی Stratum یا نود مستقل را آغاز کنید.
                </p>
              )}
              {logs.map((entry, idx) => (
                <div key={idx} className="text-emerald-400/90 leading-relaxed text-right" dir="rtl">
                  {entry}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right 4 Cols: Trust Wallet Core + Stratum Details + Hardware Specs */}
        <div className="xl:col-span-4 space-y-6">
          <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <WalletIcon size={17} className="text-emerald-400" />
                <h3 className="text-sm font-semibold text-white">آدرس کارگر Trust Wallet Core</h3>
              </div>
              <button
                type="button"
                onClick={onNavigateWallet}
                className="text-xs text-blue-400 hover:text-blue-300 whitespace-nowrap"
              >
                کیف پول و RPC
              </button>
            </div>

            <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-4 space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span>موجودی زنده آن‌چین ({targetTicker})</span>
                <button
                  type="button"
                  onClick={() => void refreshRpcBalance()}
                  disabled={loadingRpc}
                  aria-label="استعلام مجدد RPC"
                  className="text-blue-400 hover:text-blue-300 flex items-center gap-1"
                >
                  <RefreshCw size={12} className={loadingRpc ? 'animate-spin' : ''} />
                  استعلام
                </button>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-emerald-400" dir="ltr">
                {rpcBalance ? rpcBalance.balanceFormatted : '0.000000'}{' '}
                <span className="text-xs text-slate-400">{targetTicker}</span>
              </div>
              <div className="text-[11px] text-slate-400 font-mono truncate" dir="ltr">
                {rpcBalance?.networkLayer || 'RPC Standby'} · {derivedAccount?.derivationPath}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs text-slate-400 mb-1.5">
                <span>آدرس دریافت ({derivedAccount?.label})</span>
                <button
                  type="button"
                  onClick={handleCopyAddress}
                  className="text-blue-400 hover:text-blue-300 flex items-center gap-1"
                >
                  {copiedAddr ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}
                  {copiedAddr ? 'کپی شد' : 'کپی'}
                </button>
              </div>
              <div
                className="bg-[#0B1120] border border-slate-800 rounded-lg px-3 py-2 text-xs font-mono text-slate-300 truncate"
                dir="ltr"
              >
                {workerAddress}
              </div>
            </div>
          </div>

          {/* Stratum & Target Card */}
          <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">جزئیات Stratum و هدف فعلی</h3>
              <button
                type="button"
                onClick={onNavigateCoins}
                className="text-xs text-blue-400 hover:text-blue-300 whitespace-nowrap"
              >
                تغییر ارز / استخر
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex justify-between py-1.5 border-b border-slate-800">
                <span className="text-slate-400">رمزارز هدف</span>
                <span className="font-semibold text-white">
                  {targetName} ({targetTicker})
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800">
                <span className="text-slate-400">سختی / Job ID</span>
                <span className="font-mono tabular-nums text-blue-300" dir="ltr">
                  Diff {stratumState.difficulty} · {stratumState.currentJobId ? stratumState.currentJobId.slice(0, 10) : '---'}
                </span>
              </div>
              <div className="flex justify-between py-1.5 border-b border-slate-800">
                <span className="text-slate-400">Extranonce1</span>
                <span className="font-mono text-slate-200" dir="ltr">
                  {stratumState.extranonce1 || '---'}
                </span>
              </div>
              <div className="flex justify-between py-1.5">
                <span className="text-slate-400">آخرین پیام استخر</span>
                <span className="text-slate-300 truncate max-w-[180px]">{stratumState.lastPoolMessage}</span>
              </div>
            </div>
          </div>

          {/* Hardware Specs */}
          <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <HardDrive size={16} className="text-slate-400" />
              <h3 className="text-sm font-semibold text-white">مشخصات سخت‌افزار سیستم</h3>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-400">نوع دستگاه</span>
                <span className="text-slate-200">{capabilities.isMobile ? 'موبایل / تبلت' : 'دسکتاپ / سرور'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">هسته‌های CPU</span>
                <span className="font-mono tabular-nums text-slate-200">{capabilities.cpuCores} Threads</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">حافظه سیستم</span>
                <span className="font-mono tabular-nums text-slate-200">
                  {capabilities.deviceMemoryGb ? `${capabilities.deviceMemoryGb} GB` : 'نامشخص'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">وضعیت WebGPU</span>
                <span className={capabilities.webGpuSupported ? 'text-emerald-400' : 'text-amber-400'}>
                  {capabilities.webGpuSupported ? 'پشتیبانی سخت‌افزاری فعال' : 'در دسترس نیست'}
                </span>
              </div>
              <div className="text-[11px] text-slate-500 font-mono truncate pt-1" dir="ltr">
                {capabilities.gpuAdapterName}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MiningConsole;
