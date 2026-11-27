import React, { useState, useMemo } from 'react';
import {
  Search,
  Sparkles,
  Server,
  Plus,
  Trash2,
  CheckCircle2,
  Play,
  Crosshair,
  RefreshCw,
} from 'lucide-react';
import { CoinInfo, HardwareMode, MiningMode, PoolInfo } from '../types';
import { SUPPORTED_ALGORITHMS } from '../data/coinsCatalog';
import { analyzeMarketWithGemini, validateCustomPool } from '../services/geminiService';

interface CoinsPoolsRegistryProps {
  coins: CoinInfo[];
  syncSource: 'COINGECKO_LIVE' | 'VERIFIED_SNAPSHOT';
  syncedAt: number;
  isSyncingTop100: boolean;
  onRefreshTop100: () => void;
  activeCoin: CoinInfo;
  onSelectCoin: (coin: CoinInfo) => void;
  miningMode: MiningMode;
  onMiningModeChange: (mode: MiningMode) => void;
  selectedPool: PoolInfo | null;
  onSelectPool: (pool: PoolInfo) => void;
  customPoolsMap: Record<string, PoolInfo[]>;
  onAddCustomPool: (coinId: string, pool: PoolInfo) => void;
  onRemoveCustomPool: (coinId: string, poolId: string) => void;
  onStartWithSelection: (mode: MiningMode) => void;
}

const CoinsPoolsRegistry: React.FC<CoinsPoolsRegistryProps> = ({
  coins,
  syncSource,
  syncedAt,
  isSyncingTop100,
  onRefreshTop100,
  activeCoin,
  onSelectCoin,
  miningMode,
  onMiningModeChange,
  selectedPool,
  onSelectPool,
  customPoolsMap,
  onAddCustomPool,
  onRemoveCustomPool,
  onStartWithSelection,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [hwFilter, setHwFilter] = useState<'ALL' | HardwareMode>('ALL');
  const [algoFilter, setAlgoFilter] = useState<string>('ALL');

  const [aiSummary, setAiSummary] = useState<string>('');
  const [aiError, setAiError] = useState<string>('');
  const [isScanning, setIsScanning] = useState(false);

  const [showAddPool, setShowAddPool] = useState(false);
  const [poolName, setPoolName] = useState('');
  const [poolUrl, setPoolUrl] = useState('stratum+tcp://');
  const [poolPort, setPoolPort] = useState('3333');
  const [workerName, setWorkerName] = useState('worker1');
  const [poolError, setPoolError] = useState('');
  const [poolSuccessInfo, setPoolSuccessInfo] = useState('');
  const [isValidatingPool, setIsValidatingPool] = useState(false);

  const filteredCoins = useMemo(() => {
    return coins.filter((coin) => {
      const q = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !q ||
        coin.name.toLowerCase().includes(q) ||
        coin.ticker.toLowerCase().includes(q) ||
        coin.algorithm.toLowerCase().includes(q);
      const matchesHw = hwFilter === 'ALL' || coin.hardwareSupport === hwFilter;
      const matchesAlgo = algoFilter === 'ALL' || coin.algorithm.toLowerCase().includes(algoFilter.toLowerCase());
      return matchesSearch && matchesHw && matchesAlgo;
    });
  }, [coins, searchQuery, hwFilter, algoFilter]);

  const activeCoinCustomPools = customPoolsMap[activeCoin.id] || [];
  const allPoolsForCoin = [...activeCoinCustomPools, ...activeCoin.pools];

  const handleAiScan = async () => {
    setIsScanning(true);
    setAiError('');
    try {
      const result = await analyzeMarketWithGemini(hwFilter === 'HYBRID' ? 'ALL' : hwFilter);
      setAiSummary(result.marketSummary);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'خطا در تحلیل شبکه');
    } finally {
      setIsScanning(false);
    }
  };

  const handleSaveCustomPool = async (e: React.FormEvent) => {
    e.preventDefault();
    setPoolError('');
    setPoolSuccessInfo('');
    const portNum = Number(poolPort);
    setIsValidatingPool(true);
    try {
      const validation = await validateCustomPool(poolUrl, portNum);
      if (!validation.valid) {
        setPoolError(validation.error || 'برقراری اتصال TCP با استخر ناموفق بود.');
        return;
      }

      const newPool: PoolInfo = {
        id: `custom-${crypto.randomUUID().slice(0, 8)}`,
        name: poolName.trim() || `استخر خصوصی ${activeCoin.ticker}`,
        url: poolUrl.trim(),
        port: portNum,
        useTls: /^stratum\+ssl:\/\//i.test(poolUrl.trim()) || portNum === 443,
        region: 'خصوصی',
        feePercent: 0,
        minPayout: 'سفارشی',
        isCustom: true,
        workerName: workerName.trim() || 'worker1',
      };

      onAddCustomPool(activeCoin.id, newPool);
      onSelectPool(newPool);
      onMiningModeChange('PRIVATE_POOL');
      setShowAddPool(false);
      setPoolName('');
      setPoolSuccessInfo(
        validation.latencyMs !== undefined
          ? `اتصال TCP استخر تایید شد (پینگ ${validation.latencyMs}ms)`
          : 'استخر تایید و اضافه شد.'
      );
    } catch {
      setPoolError('خطا در بررسی اتصال TCP استخر با سرور');
    } finally {
      setIsValidatingPool(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">ارزهای قابل استخراج ۱۰۰ رتبه برتر بازار (Top-100)</h2>
            <p className="text-xs text-slate-400 mt-1">
              همگام‌سازی‌شده با CoinGecko ({syncSource === 'COINGECKO_LIVE' ? 'داده زنده بازار' : 'اسنپ‌شات تاییدشده'} ·{' '}
              {new Date(syncedAt).toLocaleTimeString('fa-IR')}) · انتخاب استخر عمومی، خصوصی یا نود مستقل
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start lg:self-center">
            <button
              type="button"
              onClick={onRefreshTop100}
              disabled={isSyncingTop100}
              className="px-3.5 py-2.5 bg-[#0B1120] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <RefreshCw size={14} className={isSyncingTop100 ? 'animate-spin' : ''} />
              به‌روزرسانی Top-100
            </button>
            <button
              type="button"
              onClick={handleAiScan}
              disabled={isScanning}
              className="px-4 py-2.5 bg-blue-600/15 hover:bg-blue-600/25 border border-blue-500/40 text-blue-300 text-xs font-medium rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <Sparkles size={15} />
              {isScanning ? 'در حال تحلیل با Gemini...' : 'تحلیل هوشمند ارزهای Top-100'}
            </button>
          </div>
        </div>

        {aiSummary && (
          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-3.5 text-xs text-slate-300 leading-relaxed">
            {aiSummary}
          </div>
        )}
        {aiError && (
          <div className="bg-amber-950/40 border border-amber-900/60 rounded-lg p-3 text-xs text-amber-300">
            {aiError}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-5 relative">
            <Search size={16} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی ارز Top-100 (BTC, DOGE, XMR, KAS...) یا الگوریتم"
              className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg pr-9 pl-3 py-2.5 text-xs text-white outline-none"
            />
          </div>

          <div className="md:col-span-4 flex items-center gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg">
            {(['ALL', 'CPU', 'GPU', 'HYBRID'] as const).map((hw) => (
              <button
                key={hw}
                type="button"
                onClick={() => setHwFilter(hw)}
                className={`flex-1 py-1.5 px-2 text-xs rounded-md transition-colors whitespace-nowrap ${
                  hwFilter === hw ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {hw === 'ALL' ? 'همه' : hw === 'CPU' ? 'CPU / موبایل' : hw === 'GPU' ? 'GPU' : 'هیبرید'}
              </button>
            ))}
          </div>

          <div className="md:col-span-3">
            <select
              value={algoFilter}
              onChange={(e) => setAlgoFilter(e.target.value)}
              className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2.5 text-xs text-white outline-none"
            >
              <option value="ALL">همه الگوریتم‌ها ({SUPPORTED_ALGORITHMS.length})</option>
              {SUPPORTED_ALGORITHMS.map((alg) => (
                <option key={alg.id} value={alg.id}>
                  {alg.name} ({alg.targetHardware})
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Master-Detail Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Coin Table (7 Cols) */}
        <div className="xl:col-span-7 bg-[#131C31] border border-slate-800 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#0B1120] text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4 font-medium">رتبه / ارز</th>
                  <th className="py-3 px-3 font-medium">الگوریتم</th>
                  <th className="py-3 px-3 font-medium">سخت‌افزار</th>
                  <th className="py-3 px-3 font-medium text-left">قیمت (USD)</th>
                  <th className="py-3 px-3 font-medium text-left">۲۴ ساعت</th>
                  <th className="py-3 px-4 font-medium text-left">استخرها</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {filteredCoins.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-500">
                      ارز Top-100 با این مشخصات یافت نشد.
                    </td>
                  </tr>
                )}
                {filteredCoins.map((coin) => {
                  const isSelected = coin.id === activeCoin.id;
                  const poolTotal = coin.pools.length + (customPoolsMap[coin.id]?.length || 0);
                  return (
                    <tr
                      key={coin.id}
                      onClick={() => onSelectCoin(coin)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-600/15' : 'hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-[11px] text-slate-500">#{coin.rank}</span>
                          <div>
                            <div className="font-semibold text-white">{coin.name}</div>
                            <div className="text-[11px] text-slate-400 font-mono">{coin.ticker}</div>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono text-blue-300">{coin.algorithm}</td>
                      <td className="py-3 px-3 text-slate-300">{coin.hardwareSupport}</td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-200 text-left" dir="ltr">
                        ${coin.priceUsd.toLocaleString('en-US')}
                      </td>
                      <td
                        className={`py-3 px-3 font-mono tabular-nums text-left ${
                          coin.change24h >= 0 ? 'text-emerald-400' : 'text-red-400'
                        }`}
                        dir="ltr"
                      >
                        {coin.change24h >= 0 ? '+' : ''}
                        {coin.change24h}%
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-slate-400 text-left">
                        {poolTotal}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Selected Coin & Pools Manager (5 Cols) */}
        <div className="xl:col-span-5 bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-5">
          <div className="border-b border-slate-800 pb-4">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-white">
                #{activeCoin.rank} {activeCoin.name}{' '}
                <span className="text-sm font-mono text-slate-400">({activeCoin.ticker})</span>
              </h3>
              <span className="text-xs font-mono text-emerald-400 tabular-nums" dir="ltr">
                ${activeCoin.priceUsd.toLocaleString('en-US')}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-1.5 leading-relaxed">{activeCoin.description}</p>
            <div className="mt-3 text-[11px] text-slate-400 flex flex-wrap items-center gap-2 font-mono">
              <span>{activeCoin.algorithm}</span>
              <span>·</span>
              <span>{activeCoin.networkType}</span>
              <span>·</span>
              <span>{activeCoin.derivationPath}</span>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-400 mb-2">حالت استخراج برای {activeCoin.ticker}</label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => onMiningModeChange('PUBLIC_POOL')}
                className={`py-2 px-2 text-xs rounded-md transition-colors whitespace-nowrap ${
                  miningMode === 'PUBLIC_POOL' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                استخر عمومی
              </button>
              <button
                type="button"
                onClick={() => onMiningModeChange('PRIVATE_POOL')}
                className={`py-2 px-2 text-xs rounded-md transition-colors whitespace-nowrap ${
                  miningMode === 'PRIVATE_POOL' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                استخر خصوصی
              </button>
              <button
                type="button"
                onClick={() => onMiningModeChange('SOLO_NODE')}
                className={`py-2 px-2 text-xs rounded-md transition-colors whitespace-nowrap ${
                  miningMode === 'SOLO_NODE' ? 'bg-emerald-600 text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                بدون استخر (Solo)
              </button>
            </div>
          </div>

          {miningMode === 'SOLO_NODE' ? (
            <div className="bg-[#0B1120] border border-emerald-800/50 rounded-lg p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-emerald-400">
                <Crosshair size={16} />
                حالت نود مستقل (بدون استخر) فعال است
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                در این حالت به هیچ استخری متصل نمی‌شوید؛ داده زنده ممپول و هدر بلاک مستقیماً از نود عمومی خوانده می‌شود.
              </p>
              <button
                type="button"
                onClick={() => onStartWithSelection('SOLO_NODE')}
                className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg transition-colors"
              >
                باز کردن کنسول نود مستقل {activeCoin.ticker}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-300 flex items-center gap-1.5">
                  <Server size={14} className="text-blue-400" />
                  استخرهای Stratum ({allPoolsForCoin.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowAddPool(!showAddPool);
                    setPoolError('');
                  }}
                  className="text-xs text-blue-400 hover:text-blue-300 flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus size={14} />
                  افزودن استخر خصوصی
                </button>
              </div>

              {poolSuccessInfo && (
                <div className="text-[11px] text-emerald-400 bg-emerald-950/30 border border-emerald-900/60 rounded px-3 py-1.5">
                  {poolSuccessInfo}
                </div>
              )}

              {showAddPool && (
                <form
                  onSubmit={handleSaveCustomPool}
                  className="bg-[#0B1120] border border-slate-700 rounded-lg p-3.5 space-y-3"
                >
                  <input
                    type="text"
                    value={poolName}
                    onChange={(e) => setPoolName(e.target.value)}
                    placeholder="نام استخر خصوصی"
                    className="w-full bg-[#131C31] border border-slate-700 rounded px-3 py-2 text-xs text-white outline-none"
                  />
                  <div className="grid grid-cols-3 gap-2">
                    <input
                      type="text"
                      dir="ltr"
                      value={poolUrl}
                      onChange={(e) => setPoolUrl(e.target.value)}
                      placeholder="stratum+tcp://solo.ckpool.org"
                      className="col-span-2 bg-[#131C31] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-white outline-none"
                    />
                    <input
                      type="number"
                      dir="ltr"
                      value={poolPort}
                      onChange={(e) => setPoolPort(e.target.value)}
                      placeholder="3333"
                      className="bg-[#131C31] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-white outline-none"
                    />
                  </div>
                  <input
                    type="text"
                    dir="ltr"
                    value={workerName}
                    onChange={(e) => setWorkerName(e.target.value)}
                    placeholder="Worker Name"
                    className="w-full bg-[#131C31] border border-slate-700 rounded px-3 py-2 text-xs font-mono text-white outline-none"
                  />
                  {poolError && <p className="text-[11px] text-red-400">{poolError}</p>}
                  <button
                    type="submit"
                    disabled={isValidatingPool}
                    className="w-full py-2 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded transition-colors"
                  >
                    {isValidatingPool ? 'در حال تست واقعی سوکت TCP...' : 'تست اتصال TCP و ذخیره استخر'}
                  </button>
                </form>
              )}

              <div className="space-y-2 max-h-64 overflow-y-auto">
                {allPoolsForCoin.map((pool) => {
                  const isPoolActive = selectedPool?.id === pool.id;
                  return (
                    <div
                      key={pool.id}
                      onClick={() => {
                        onSelectPool(pool);
                        onMiningModeChange(pool.isCustom ? 'PRIVATE_POOL' : 'PUBLIC_POOL');
                      }}
                      className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                        isPoolActive
                          ? 'bg-blue-600/15 border-blue-500'
                          : 'bg-[#0B1120] border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {isPoolActive && <CheckCircle2 size={14} className="text-blue-400" />}
                          <span className="text-xs font-semibold text-white">{pool.name}</span>
                        </div>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400">
                          <span>{pool.region}</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">کارمزد {pool.feePercent}%</span>
                          {pool.isCustom && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveCustomPool(activeCoin.id, pool.id);
                              }}
                              className="text-red-400 hover:text-red-300 mr-1"
                              aria-label="حذف استخر خصوصی"
                            >
                              <Trash2 size={13} />
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="mt-1.5 text-[11px] font-mono text-slate-400 truncate" dir="ltr">
                        {pool.url}:{pool.port} · Min: {pool.minPayout}
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => onStartWithSelection(miningMode)}
                className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors"
              >
                <Play size={15} fill="currentColor" />
                اتصال واقعی Stratum و شروع استخراج {activeCoin.ticker}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default CoinsPoolsRegistry;
