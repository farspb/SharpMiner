import React, { useState, useEffect } from 'react';
import { ShieldCheck, KeyRound, Upload, RefreshCw, Copy, Check, Lock } from 'lucide-react';
import { validateTrustWalletMnemonic } from '../services/trustWalletCore';

interface WalletGateProps {
  mode: 'NO_WALLET' | 'LOCKED';
  storedMeta: { walletLabel: string; createdAt: number } | null;
  onGenerateSeed: () => Promise<string>;
  onCreateWallet: (mnemonic: string, pin: string, label: string) => Promise<unknown>;
  onUnlock: (pin: string) => Promise<unknown>;
  onImportBackup: (json: string, pin: string) => Promise<unknown>;
  onResetVault: () => void;
}

const WalletGate: React.FC<WalletGateProps> = ({
  mode,
  storedMeta,
  onGenerateSeed,
  onCreateWallet,
  onUnlock,
  onImportBackup,
  onResetVault,
}) => {
  const [activeTab, setActiveTab] = useState<'CREATE' | 'IMPORT_SEED' | 'IMPORT_FILE'>('CREATE');
  const [generatedSeed, setGeneratedSeed] = useState<string>('');
  const [isGeneratingSeed, setIsGeneratingSeed] = useState(false);
  const [seedSavedAck, setSeedSavedAck] = useState(false);
  const [copiedSeed, setCopiedSeed] = useState(false);

  const [walletLabel, setWalletLabel] = useState('کیف پول Trust Wallet Core');
  const [importSeedText, setImportSeedText] = useState('');
  const [backupJsonText, setBackupJsonText] = useState('');
  const [pin, setPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [showRestoreInLocked, setShowRestoreInLocked] = useState(false);

  useEffect(() => {
    let active = true;
    if (mode === 'NO_WALLET' && !generatedSeed) {
      setIsGeneratingSeed(true);
      onGenerateSeed()
        .then((seed) => {
          if (active) setGeneratedSeed(seed);
        })
        .catch((err) => {
          if (active) {
            setErrorMsg(err instanceof Error ? err.message : 'خطا در بارگذاری هسته Trust Wallet Core WASM');
          }
        })
        .finally(() => {
          if (active) setIsGeneratingSeed(false);
        });
    }
    return () => {
      active = false;
    };
  }, [mode, generatedSeed, onGenerateSeed]);

  const handleRegenerateSeed = async () => {
    setErrorMsg('');
    setIsGeneratingSeed(true);
    try {
      const next = await onGenerateSeed();
      setGeneratedSeed(next);
      setSeedSavedAck(false);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در تولید عبارت بازیابی');
    } finally {
      setIsGeneratingSeed(false);
    }
  };

  const handleCopySeed = async () => {
    if (!generatedSeed) return;
    await navigator.clipboard.writeText(generatedSeed);
    setCopiedSeed(true);
    window.setTimeout(() => setCopiedSeed(false), 2000);
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!generatedSeed) {
      setErrorMsg('هسته Trust Wallet Core هنوز آماده نشده است.');
      return;
    }
    if (!seedSavedAck) {
      setErrorMsg('لطفاً تایید کنید که ۱۲ کلمه بازیابی را در جای امن یادداشت کرده‌اید.');
      return;
    }
    if (pin.length < 4) {
      setErrorMsg('رمز عبور امنیتی باید حداقل ۴ کاراکتر باشد.');
      return;
    }
    if (pin !== confirmPin) {
      setErrorMsg('رمز عبور و تکرار آن مطابقت ندارند.');
      return;
    }
    setIsBusy(true);
    try {
      await onCreateWallet(generatedSeed, pin, walletLabel);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در ساخت کیف پول');
    } finally {
      setIsBusy(false);
    }
  };

  const handleImportSeedSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setIsBusy(true);
    try {
      const valid = await validateTrustWalletMnemonic(importSeedText);
      if (!valid) {
        setErrorMsg('عبارت بازیابی واردشده طبق استاندارد BIP-39 تراست ولت معتبر نیست.');
        return;
      }
      if (pin.length < 4) {
        setErrorMsg('یک رمز عبور حداقل ۴ کاراکتری برای قفل این دستگاه وارد کنید.');
        return;
      }
      await onCreateWallet(importSeedText, pin, walletLabel || 'کیف پول بازیابی‌شده');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در بازیابی کیف پول');
    } finally {
      setIsBusy(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBackupJsonText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleImportBackupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!backupJsonText.trim()) {
      setErrorMsg('لطفاً فایل پشتیبان JSON را انتخاب یا متن آن را وارد کنید.');
      return;
    }
    if (!pin) {
      setErrorMsg('رمز عبور صندوق پشتیبان را وارد کنید.');
      return;
    }
    setIsBusy(true);
    try {
      await onImportBackup(backupJsonText, pin);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'رمز عبور یا فایل پشتیبان نادرست است.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleUnlockSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!pin) {
      setErrorMsg('لطفاً رمز عبور خود را وارد کنید.');
      return;
    }
    setIsBusy(true);
    try {
      await onUnlock(pin);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'رمز عبور نادرست است.');
    } finally {
      setIsBusy(false);
    }
  };

  if (mode === 'LOCKED' && !showRestoreInLocked) {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-[#131C31] border border-slate-800 rounded-xl p-6 sm:p-8">
          <div className="flex items-center justify-between border-b border-slate-800 pb-4 mb-6">
            <div>
              <h1 className="text-xl font-bold text-white">EcoMiner · Trust Core Vault</h1>
              <p className="text-xs text-slate-400 mt-1">
                {storedMeta?.walletLabel || 'کیف پول رمزنگاری‌شده'} · موتور متن‌باز @trustwallet/wallet-core
              </p>
            </div>
            <div className="w-10 h-10 rounded-lg bg-slate-900 border border-slate-700 flex items-center justify-center text-blue-400">
              <Lock size={18} />
            </div>
          </div>

          <form onSubmit={handleUnlockSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-2">رمز عبور کیف پول</label>
              <input
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder="رمز عبور خود را وارد کنید..."
                autoFocus
                className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-4 py-3 text-sm text-white outline-none font-mono"
              />
            </div>

            {errorMsg && (
              <div className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              {isBusy ? 'در حال رمزگشایی...' : 'باز کردن قفل و ورود به کنسول'}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
            <button
              type="button"
              onClick={() => {
                setErrorMsg('');
                setPin('');
                setShowRestoreInLocked(true);
              }}
              className="hover:text-slate-200 underline underline-offset-4"
            >
              بازیابی با ۱۲ کلمه یا فایل پشتیبان
            </button>
            <button
              type="button"
              onClick={() => onResetVault()}
              className="text-red-400 hover:text-red-300"
            >
              ساخت کیف پول جدید
            </button>
          </div>
        </div>
      </div>
    );
  }

  const seedWords = generatedSeed ? generatedSeed.split(' ') : [];

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex items-center justify-center p-4 py-10">
      <div className="w-full max-w-2xl bg-[#131C31] border border-slate-800 rounded-xl p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5 mb-6">
          <div>
            <h1 className="text-2xl font-bold text-white">راه‌اندازی کیف پول رسمی Trust Wallet Core</h1>
            <p className="text-xs text-slate-400 mt-1">
              موتور متن‌باز WASM · اشتقاق کلیدهای BIP-39 / BIP-44 / BIP-84 و امضای واقعی تراکنش
            </p>
          </div>
          {showRestoreInLocked && (
            <button
              type="button"
              onClick={() => setShowRestoreInLocked(false)}
              className="text-xs text-blue-400 hover:text-blue-300 self-start sm:self-center whitespace-nowrap"
            >
              بازگشت به صفحه رمز
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B1120] border border-slate-800 rounded-lg mb-6">
          <button
            type="button"
            onClick={() => {
              setActiveTab('CREATE');
              setErrorMsg('');
            }}
            className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap truncate ${
              activeTab === 'CREATE'
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            ساخت کیف پول جدید
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('IMPORT_SEED');
              setErrorMsg('');
            }}
            className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap truncate ${
              activeTab === 'IMPORT_SEED'
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            بازیابی با ۱۲ کلمه
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('IMPORT_FILE');
              setErrorMsg('');
            }}
            className={`py-2 px-3 text-xs font-medium rounded-md transition-colors whitespace-nowrap truncate ${
              activeTab === 'IMPORT_FILE'
                ? 'bg-blue-600 text-white'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            ورود فایل پشتیبان
          </button>
        </div>

        {activeTab === 'CREATE' && (
          <form onSubmit={handleCreateSubmit} className="space-y-5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300 flex items-center gap-2">
                <KeyRound size={15} className="text-blue-400" />
                عبارت بازیابی ۱۲ کلمه‌ای (BIP-39 Trust Wallet Core)
              </span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleCopySeed}
                  disabled={!generatedSeed}
                  className="text-xs text-slate-300 hover:text-white disabled:opacity-40 flex items-center gap-1 whitespace-nowrap"
                >
                  {copiedSeed ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  {copiedSeed ? 'کپی شد' : 'کپی کلمات'}
                </button>
                <button
                  type="button"
                  onClick={handleRegenerateSeed}
                  disabled={isGeneratingSeed}
                  className="text-xs text-blue-400 hover:text-blue-300 disabled:opacity-40 flex items-center gap-1 whitespace-nowrap"
                >
                  <RefreshCw size={14} className={isGeneratingSeed ? 'animate-spin' : ''} />
                  تولید مجدد
                </button>
              </div>
            </div>

            {isGeneratingSeed && seedWords.length === 0 ? (
              <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-6 text-center text-xs text-slate-400">
                در حال بارگذاری ماژول رمزنگاری WASM پروژه متن‌باز Trust Wallet Core...
              </div>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2 bg-[#0B1120] border border-slate-800 rounded-lg p-4">
                {seedWords.map((word, idx) => (
                  <div
                    key={`${word}-${idx}`}
                    className="flex items-center justify-between bg-[#131C31] border border-slate-800 rounded px-2.5 py-2 text-xs font-mono"
                  >
                    <span className="text-slate-500 tabular-nums">{idx + 1}.</span>
                    <span className="text-slate-100 font-medium" dir="ltr">
                      {word}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={seedSavedAck}
                onChange={(e) => setSeedSavedAck(e.target.checked)}
                className="mt-0.5 accent-blue-600"
              />
              <span>
                این ۱۲ کلمه را به ترتیب یادداشت کردم. می‌دانم برای بازیابی دارایی‌ها در گوشی، سیستم دیگر یا اپلیکیشن تراست ولت به این عبارت نیاز دارم.
              </span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">نام کیف پول</label>
                <input
                  type="text"
                  value={walletLabel}
                  onChange={(e) => setWalletLabel(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">رمز عبور (حداقل ۴ کاراکتر)</label>
                <input
                  type="password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="••••"
                  className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2.5 text-sm text-white outline-none font-mono"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">تکرار رمز عبور</label>
                <input
                  type="password"
                  value={confirmPin}
                  onChange={(e) => setConfirmPin(e.target.value)}
                  placeholder="••••"
                  className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2.5 text-sm text-white outline-none font-mono"
                />
              </div>
            </div>

            {errorMsg && (
              <div className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isBusy || isGeneratingSeed || !generatedSeed}
              className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
            >
              <ShieldCheck size={17} />
              {isBusy ? 'در حال اشتقاق آدرس‌ها و رمزنگاری...' : 'تایید و ایجاد کیف پول Trust Core'}
            </button>
          </form>
        )}

        {activeTab === 'IMPORT_SEED' && (
          <form onSubmit={handleImportSeedSubmit} className="space-y-4">
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">
                عبارت بازیابی ۱۲ یا ۲۴ کلمه‌ای خود را با فاصله وارد کنید
              </label>
              <textarea
                rows={3}
                dir="ltr"
                value={importSeedText}
                onChange={(e) => setImportSeedText(e.target.value)}
                placeholder="word1 word2 word3 ... word12"
                className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg p-3 text-sm text-white font-mono outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">نام کیف پول</label>
                <input
                  type="text"
                  value={walletLabel}
                  onChange={(e) => setWalletLabel(e.target.value)}
                  className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2.5 text-sm text-white outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">رمز عبور جدید روی این دستگاه</label>
                <input
                  type="password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  placeholder="حداقل ۴ کاراکتر"
                  className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2.5 text-sm text-white outline-none font-mono"
                />
              </div>
            </div>
            {errorMsg && (
              <div className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2">
                {errorMsg}
              </div>
            )}
            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {isBusy ? 'در حال اشتقاق آدرس‌ها با Trust Core...' : 'بازیابی کیف پول و ورود'}
            </button>
          </form>
        )}

        {activeTab === 'IMPORT_FILE' && (
          <form onSubmit={handleImportBackupSubmit} className="space-y-4">
            <div className="border border-dashed border-slate-700 rounded-lg p-4 bg-[#0B1120]">
              <label className="flex flex-col items-center justify-center gap-2 cursor-pointer text-xs text-slate-400 hover:text-slate-200">
                <Upload size={20} className="text-blue-400" />
                <span>انتخاب فایل پشتیبان رمزنگاری‌شده (.json)</span>
                <input type="file" accept=".json,application/json" onChange={handleFileUpload} className="hidden" />
              </label>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">یا متن فایل JSON را اینجا جای‌گذاری کنید</label>
              <textarea
                rows={3}
                dir="ltr"
                value={backupJsonText}
                onChange={(e) => setBackupJsonText(e.target.value)}
                placeholder='{"version":4,"engine":"TRUST_WALLET_CORE_WASM","salt":"..."}'
                className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg p-3 text-xs text-slate-200 font-mono outline-none"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1.5">رمز عبور فایل پشتیبان</label>
              <input
                type="password"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                className="w-full bg-[#0B1120] border border-slate-700 focus:border-blue-500 rounded-lg px-3 py-2.5 text-sm text-white outline-none font-mono"
              />
            </div>
            {errorMsg && (
              <div className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2">
                {errorMsg}
              </div>
            )}
            <button
              type="submit"
              disabled={isBusy}
              className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              {isBusy ? 'در حال رمزگشایی پشتیبان...' : 'بازیابی صندوق و ورود'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default WalletGate;
