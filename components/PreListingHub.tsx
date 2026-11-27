import React, { useState } from 'react';
import { Rocket, Sparkles, Play, ExternalLink, Droplets } from 'lucide-react';
import { PreListingToken } from '../types';
import { PRE_LISTING_TOKENS } from '../data/coinsCatalog';
import { scanPreListingOpportunities } from '../services/geminiService';

interface PreListingHubProps {
  activePreListing: PreListingToken | null;
  onStartPreListing: (token: PreListingToken) => void;
}

const STAGE_LABELS: Record<PreListingToken['stage'], string> = {
  PRE_MAINNET: 'پیش‌مین‌نت (آماده لیستینگ)',
  TESTNET_ACTIVE: 'تست‌نت فعال',
  LISTING_SOON: 'در آستانه لیستینگ',
};

const PreListingHub: React.FC<PreListingHubProps> = ({
  activePreListing,
  onStartPreListing,
}) => {
  const [aiSummary, setAiSummary] = useState('');
  const [aiTokens, setAiTokens] = useState<Partial<PreListingToken>[]>([]);
  const [aiError, setAiError] = useState('');
  const [isScanning, setIsScanning] = useState(false);

  const handleScanPreListing = async () => {
    setIsScanning(true);
    setAiError('');
    try {
      const res = await scanPreListingOpportunities();
      setAiSummary(res.summary || '');
      setAiTokens(Array.isArray(res.tokens) ? res.tokens : []);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'خطا در رصد هوشمند پیش‌عرضه');
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Gemini Pre-Listing Radar */}
      <div className="bg-[#131C31] border border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Rocket size={18} className="text-amber-400" />
              <h2 className="text-lg font-bold text-white">ماژول استخراج توکن‌های پیش‌عرضه و شبکه‌های تست‌نت</h2>
            </div>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              اتصال مستقیم به شبکه‌های تست‌نت و Pre-Mainnet معتبر پیش از لیست شدن در صرافی‌ها (Quai، Tari، Bitcoin Testnet4، Sepolia و Kaspa TN11)
            </p>
          </div>

          <button
            type="button"
            onClick={handleScanPreListing}
            disabled={isScanning}
            className="px-4 py-2.5 bg-amber-600/15 hover:bg-amber-600/25 border border-amber-500/40 text-amber-300 text-xs font-medium rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap self-start lg:self-center"
          >
            <Sparkles size={15} />
            {isScanning ? 'در حال رصد شبکه‌های پیش‌عرضه...' : 'رصد هوشمند توکن‌های در آستانه لیستینگ'}
          </button>
        </div>

        {aiSummary && (
          <div className="bg-[#0B1120] border border-slate-800 rounded-lg p-4 space-y-3">
            <div className="text-xs font-semibold text-amber-300">گزارش تحلیلگر Gemini از پروژه‌های Pre-Listing:</div>
            <p className="text-xs text-slate-300 leading-relaxed">{aiSummary}</p>
            {aiTokens.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
                {aiTokens.map((t, idx) => (
                  <div key={`${t.ticker}-${idx}`} className="bg-[#131C31] border border-slate-800 rounded-lg p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between font-semibold text-white">
                      <span>{t.name} ({t.ticker})</span>
                      <span className="font-mono text-blue-300">{t.algorithm}</span>
                    </div>
                    <div className="text-[11px] text-emerald-400">{t.listingProbability}</div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">{t.description}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {aiError && (
          <div className="bg-amber-950/40 border border-amber-900/60 rounded-lg p-3 text-xs text-amber-300">
            {aiError}
          </div>
        )}
      </div>

      {/* Pre-Listing & Testnet Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {PRE_LISTING_TOKENS.map((token) => {
          const isActive = activePreListing?.id === token.id;
          return (
            <div
              key={token.id}
              className={`bg-[#131C31] border rounded-xl p-5 flex flex-col justify-between gap-4 ${
                isActive ? 'border-blue-500' : 'border-slate-800'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-base font-bold text-white">
                      {token.name} <span className="font-mono text-xs text-slate-400">({token.ticker})</span>
                    </h3>
                    <div className="text-xs text-slate-400 mt-0.5">{token.networkName}</div>
                  </div>
                  <span className="text-[11px] px-2.5 py-1 rounded-md bg-[#0B1120] border border-slate-700 text-amber-300 whitespace-nowrap shrink-0">
                    {STAGE_LABELS[token.stage]}
                  </span>
                </div>

                <p className="text-xs text-slate-300 leading-relaxed">{token.description}</p>

                <div className="grid grid-cols-2 gap-2.5 bg-[#0B1120] border border-slate-800 rounded-lg p-3 text-xs">
                  <div>
                    <div className="text-slate-500 text-[11px]">الگوریتم و سخت‌افزار</div>
                    <div className="font-mono text-blue-300 mt-0.5">
                      {token.algorithm} · {token.hardwareSupport}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 text-[11px]">احتمال و وضعیت لیستینگ</div>
                    <div className="text-emerald-400 font-medium mt-0.5 truncate">{token.listingProbability}</div>
                  </div>
                  <div className="col-span-2 pt-1 border-t border-slate-800/80">
                    <div className="text-slate-500 text-[11px]">استخر Stratum / نود RPC</div>
                    <div className="font-mono text-[11px] text-slate-300 truncate mt-0.5" dir="ltr">
                      {token.poolUrl}:{token.poolPort} · {token.rpcEndpoint}
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => onStartPreListing(token)}
                  className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  <Play size={14} fill="currentColor" />
                  شروع استخراج {token.ticker}
                </button>

                {token.faucetUrl && (
                  <a
                    href={token.faucetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="py-2.5 px-3 bg-[#0B1120] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <Droplets size={13} className="text-blue-400" />
                    فاست تست‌نت
                  </a>
                )}

                <a
                  href={token.explorerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="py-2.5 px-3 bg-[#0B1120] hover:bg-slate-800 border border-slate-700 text-slate-300 text-xs rounded-lg flex items-center gap-1.5 whitespace-nowrap"
                >
                  <ExternalLink size={13} />
                  اکسپلورر
                </a>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default PreListingHub;
