import React, { useState, useEffect, useCallback } from 'react';
import {
  Cpu,
  Coins,
  Rocket,
  Crosshair,
  Wallet as WalletIcon,
  Database,
  Bell,
  Lock,
} from 'lucide-react';
import { AppView, CoinInfo, MiningMode, PreListingToken, ServerLedgerData } from '../types';
import { TOP100_MINEABLE_COINS, PRE_LISTING_TOKENS } from '../data/coinsCatalog';
import { fetchServerLedger, fetchTop100MineableCoins } from '../services/geminiService';
import { useWallet } from '../hooks/useWallet';
import { useMiner } from '../hooks/useMiner';
import WalletGate from './WalletGate';
import MiningConsole from './MiningConsole';
import CoinsPoolsRegistry from './CoinsPoolsRegistry';
import PreListingHub from './PreListingHub';
import SoloTxHunter from './SoloTxHunter';
import WalletHub from './WalletHub';
import PersistentLedgerView from './PersistentLedgerView';

const Dashboard: React.FC = () => {
  const {
    vaultStatus,
    storedMeta,
    wallet,
    generateNewSeed,
    createWallet,
    unlockWallet,
    lockWallet,
    revealMnemonic,
    exportEncryptedBackup,
    importEncryptedBackup,
    resetLocalVault,
    saveLastActiveCoin,
    signAndBroadcast,
    addCustomPool,
    removeCustomPool,
    markNotificationsRead,
  } = useWallet();

  const [activeView, setActiveView] = useState<AppView>('CONSOLE');
  const [coins, setCoins] = useState<CoinInfo[]>(TOP100_MINEABLE_COINS);
  const [syncSource, setSyncSource] = useState<'COINGECKO_LIVE' | 'VERIFIED_SNAPSHOT'>('VERIFIED_SNAPSHOT');
  const [syncedAt, setSyncedAt] = useState<number>(Date.now());
  const [isSyncingTop100, setIsSyncingTop100] = useState(false);

  const [activeCoin, setActiveCoin] = useState<CoinInfo>(TOP100_MINEABLE_COINS[0]);
  const [activePreListing, setActivePreListing] = useState<PreListingToken | null>(null);
  const [showNotifications, setShowNotifications] = useState(false);

  const [ledger, setLedger] = useState<ServerLedgerData>({
    sessions: [],
    logs: [],
    transfers: [],
    hashrateHistory: [],
  });
  const [isLoadingLedger, setIsLoadingLedger] = useState(false);

  const refreshTop100 = useCallback(async () => {
    setIsSyncingTop100(true);
    try {
      const res = await fetchTop100MineableCoins();
      if (Array.isArray(res.coins) && res.coins.length > 0) {
        setCoins(res.coins);
        setSyncSource(res.source);
        setSyncedAt(res.syncedAt);
        setActiveCoin((prev) => res.coins.find((c) => c.id === prev.id) || res.coins[0]);
      }
    } catch {
      // Keep verified snapshot if offline
    } finally {
      setIsSyncingTop100(false);
    }
  }, []);

  const refreshLedger = useCallback(async () => {
    setIsLoadingLedger(true);
    try {
      const data = await fetchServerLedger();
      setLedger(data);
    } catch {
      // ignore transient errors
    } finally {
      setIsLoadingLedger(false);
    }
  }, []);

  useEffect(() => {
    void refreshTop100();
    void refreshLedger();
  }, [refreshTop100, refreshLedger]);

  // Restore last active coin when wallet unlocks
  useEffect(() => {
    if (wallet?.lastActiveTicker) {
      const found = coins.find((c) => c.ticker === wallet.lastActiveTicker);
      if (found) setActiveCoin(found);
    }
  }, [wallet?.lastActiveTicker, coins]);

  const handleSelectCoin = (coin: CoinInfo) => {
    setActiveCoin(coin);
    setActivePreListing(null);
    saveLastActiveCoin(coin.ticker);
  };

  const targetWorkerKey = activePreListing ? activePreListing.walletCoreCoinKey : activeCoin.walletCoreCoinKey;
  const activeWorkerAddress = wallet?.accounts[targetWorkerKey]?.address || '';

  const miner = useMiner(activeCoin, activePreListing, activeWorkerAddress, refreshLedger);

  if (vaultStatus === 'LOADING') {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-300 flex items-center justify-center text-sm">
        در حال بارگذاری هسته امنیتی Trust Wallet Core...
      </div>
    );
  }

  if (vaultStatus === 'NO_WALLET' || vaultStatus === 'LOCKED' || !wallet) {
    return (
      <WalletGate
        mode={vaultStatus === 'LOCKED' ? 'LOCKED' : 'NO_WALLET'}
        storedMeta={storedMeta}
        onGenerateSeed={generateNewSeed}
        onCreateWallet={createWallet}
        onUnlock={unlockWallet}
        onImportBackup={importEncryptedBackup}
        onResetVault={resetLocalVault}
      />
    );
  }

  const unreadCount = wallet.notifications.filter((n) => !n.read).length;

  const navItems: { id: AppView; label: string; shortLabel: string; icon: React.ReactNode }[] = [
    { id: 'CONSOLE', label: 'کنسول استخراج', shortLabel: 'کنسول', icon: <Cpu size={17} /> },
    { id: 'COINS_POOLS', label: '۱۰۰ ارز برتر و استخرها', shortLabel: 'Top-100', icon: <Coins size={17} /> },
    { id: 'PRE_LISTING', label: 'پیش‌عرضه و تست‌نت', shortLabel: 'پیش‌عرضه', icon: <Rocket size={17} /> },
    { id: 'SOLO_HUNTER', label: 'نود مستقل و شکار', shortLabel: 'سولو', icon: <Crosshair size={17} /> },
    { id: 'WALLET', label: 'کیف پول Trust Core', shortLabel: 'کیف پول', icon: <WalletIcon size={17} /> },
    { id: 'LEDGER', label: 'دفتر کل سرور', shortLabel: 'دفتر کل', icon: <Database size={17} /> },
  ];

  const handleStartFromSubView = (mode: MiningMode) => {
    setActivePreListing(null);
    miner.setMiningMode(mode);
    miner.startMining(mode);
    if (mode === 'SOLO_NODE') {
      setActiveView('SOLO_HUNTER');
    } else {
      setActiveView('CONSOLE');
    }
  };

  const handleStartPreListing = (token: PreListingToken) => {
    setActivePreListing(token);
    miner.startMining('PRE_LISTING', token);
    setActiveView('CONSOLE');
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      {/* 3-Zone Top Bar */}
      <header className="h-16 px-4 lg:px-8 border-b border-slate-800 bg-[#0B1120] flex items-center justify-between gap-6 sticky top-0 z-40">
        <span className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          EcoMiner Pro
        </span>

        <nav className="hidden lg:flex items-center gap-5 text-xs font-medium">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveView(item.id);
                if (item.id === 'LEDGER') void refreshLedger();
              }}
              className={`py-1.5 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                activeView === item.id
                  ? 'text-white border-blue-500'
                  : 'text-slate-400 border-transparent hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowNotifications(!showNotifications);
                markNotificationsRead();
              }}
              aria-label="اعلان‌های کیف پول"
              className="p-2 rounded-lg bg-[#131C31] border border-slate-800 text-slate-300 hover:text-white relative"
            >
              <Bell size={16} />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -left-1 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-[10px] font-mono text-white flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            {showNotifications && (
              <div className="absolute left-0 top-12 w-80 bg-[#131C31] border border-slate-700 rounded-xl shadow-2xl p-3 z-50">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2">
                  <span className="text-xs font-semibold text-white">رویدادهای کیف پول و شبکه</span>
                  <button
                    type="button"
                    onClick={() => setShowNotifications(false)}
                    className="text-[11px] text-slate-400 hover:text-white"
                  >
                    بستن
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto space-y-2">
                  {wallet.notifications.length === 0 && (
                    <p className="text-xs text-slate-500 text-center py-6">اعلانی ثبت نشده است</p>
                  )}
                  {wallet.notifications.map((n) => (
                    <div key={n.id} className="bg-[#0B1120] border border-slate-800 rounded-lg p-2.5 space-y-1">
                      <div className="text-xs font-semibold text-emerald-400">{n.title}</div>
                      <div className="text-[11px] text-slate-300 leading-relaxed">{n.message}</div>
                      <div className="text-[10px] text-slate-500 font-mono">
                        {new Date(n.timestamp).toLocaleTimeString('fa-IR')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={lockWallet}
            className="px-3.5 py-2 bg-[#131C31] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <Lock size={14} />
            قفل امنیتی
          </button>
        </div>
      </header>

      {/* Main Content Workspace */}
      <div className="flex-1 flex max-w-[1440px] w-full mx-auto">
        <aside className="hidden lg:flex flex-col w-64 shrink-0 border-l border-slate-800 p-4 gap-2">
          {navItems.map((item) => {
            const active = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveView(item.id);
                  if (item.id === 'LEDGER') void refreshLedger();
                }}
                className={`w-full px-3.5 py-2.5 rounded-lg flex items-center gap-3 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:bg-[#131C31] hover:text-slate-200'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="mt-auto bg-[#131C31] border border-slate-800 rounded-xl p-4 space-y-2 text-xs">
            <div className="text-slate-400">هدف استخراج فعلی</div>
            <div className="font-bold text-white text-sm">
              {activePreListing ? `${activePreListing.name} (${activePreListing.ticker})` : `${activeCoin.name} (${activeCoin.ticker})`}
            </div>
            <div className="text-slate-400 font-mono text-[11px]">
              {activePreListing ? activePreListing.algorithm : activeCoin.algorithm} ·{' '}
              {miner.miningMode === 'SOLO_NODE'
                ? 'نود مستقل'
                : miner.miningMode === 'PRE_LISTING'
                ? 'پیش‌عرضه / تست‌نت'
                : 'Stratum TCP'}
            </div>
            <div className="pt-2 border-t border-slate-800 flex justify-between font-mono tabular-nums">
              <span className="text-slate-400">نرخ هش:</span>
              <span className="text-emerald-400" dir="ltr">
                {miner.stats.totalHashRate.toLocaleString('en-US')} H/s
              </span>
            </div>
          </div>
        </aside>

        <main className="flex-1 p-4 md:p-6 lg:p-8 pb-24 lg:pb-8 min-w-0">
          {activeView === 'CONSOLE' && (
            <MiningConsole
              activeCoin={activeCoin}
              activePreListing={activePreListing}
              wallet={wallet}
              status={miner.status}
              stats={miner.stats}
              stratumState={miner.stratumState}
              hardwareMode={miner.hardwareMode}
              onHardwareModeChange={miner.setHardwareMode}
              powerProfile={miner.powerProfile}
              onApplyProfile={miner.applyPowerProfile}
              miningMode={miner.miningMode}
              selectedPool={miner.selectedPool}
              cpuLimit={miner.cpuLimit}
              onCpuLimitChange={miner.setCpuLimit}
              gpuLimit={miner.gpuLimit}
              onGpuLimitChange={miner.setGpuLimit}
              threadCount={miner.threadCount}
              onThreadCountChange={miner.setThreadCount}
              capabilities={miner.capabilities}
              logs={miner.logs}
              wsConnected={miner.wsConnected}
              onStartMining={miner.startMining}
              onStopMining={miner.stopMining}
              onNavigateCoins={() => setActiveView('COINS_POOLS')}
              onNavigateSolo={() => setActiveView('SOLO_HUNTER')}
              onNavigateWallet={() => setActiveView('WALLET')}
            />
          )}

          {activeView === 'COINS_POOLS' && (
            <CoinsPoolsRegistry
              coins={coins}
              syncSource={syncSource}
              syncedAt={syncedAt}
              isSyncingTop100={isSyncingTop100}
              onRefreshTop100={() => void refreshTop100()}
              activeCoin={activeCoin}
              onSelectCoin={handleSelectCoin}
              miningMode={miner.miningMode}
              onMiningModeChange={miner.setMiningMode}
              selectedPool={miner.selectedPool}
              onSelectPool={miner.setSelectedPool}
              customPoolsMap={wallet.customPools || {}}
              onAddCustomPool={addCustomPool}
              onRemoveCustomPool={removeCustomPool}
              onStartWithSelection={handleStartFromSubView}
            />
          )}

          {activeView === 'PRE_LISTING' && (
            <PreListingHub
              activePreListing={activePreListing}
              onStartPreListing={handleStartPreListing}
            />
          )}

          {activeView === 'SOLO_HUNTER' && (
            <SoloTxHunter
              activeCoin={activeCoin}
              status={miner.status}
              stats={miner.stats}
              wsConnected={miner.wsConnected}
              mempool={miner.mempool}
              blockTemplate={miner.blockTemplate}
              soloTargetMode={miner.soloTargetMode}
              onSoloTargetModeChange={miner.setSoloTargetMode}
              selectedTx={miner.selectedTx}
              onSelectTx={miner.setSelectedTx}
              soloSolves={miner.soloSolves}
              onStartSolo={miner.startMining}
              onStopMining={miner.stopMining}
            />
          )}

          {activeView === 'WALLET' && (
            <WalletHub
              wallet={wallet}
              coins={coins}
              preListingTokens={PRE_LISTING_TOKENS}
              activeCoin={activeCoin}
              transfers={ledger.transfers}
              onSelectCoin={handleSelectCoin}
              onSignAndBroadcast={signAndBroadcast}
              onRefreshLedger={() => void refreshLedger()}
              onExportBackup={exportEncryptedBackup}
              onRevealMnemonic={revealMnemonic}
              onLockWallet={lockWallet}
            />
          )}

          {activeView === 'LEDGER' && (
            <PersistentLedgerView
              ledger={ledger}
              isLoading={isLoadingLedger}
              onRefresh={() => void refreshLedger()}
            />
          )}
        </main>
      </div>

      {/* Mobile Bottom Thumb Nav */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 h-14 bg-[#0B1120] border-t border-slate-800 grid grid-cols-6 z-40">
        {navItems.map((item) => {
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveView(item.id);
                if (item.id === 'LEDGER') void refreshLedger();
              }}
              className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium whitespace-nowrap ${
                active ? 'text-blue-400' : 'text-slate-400'
              }`}
            >
              {item.icon}
              <span>{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};

export default Dashboard;