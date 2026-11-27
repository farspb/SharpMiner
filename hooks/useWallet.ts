import { useState, useEffect, useCallback, useRef } from 'react';
import {
  EncryptedVaultRecord,
  PersistentTransferRecord,
  PoolInfo,
  WalletAccount,
  WalletCoreCoinKey,
} from '../types';
import {
  decryptVaultPayload,
  deriveAllWalletCoreAccounts,
  encryptVaultPayload,
  generateTrustWalletMnemonic,
  signEvmTransactionWithCore,
  signUtxoIntentWithCore,
  validateAddressWithWalletCore,
  validateTrustWalletMnemonic,
} from '../services/trustWalletCore';
import { broadcastSignedTransaction, fetchLiveRpcBalance } from '../services/geminiService';

const VAULT_STORAGE_KEY = 'ecominer_tw_core_vault_v4';

export type VaultStatus = 'LOADING' | 'NO_WALLET' | 'LOCKED' | 'UNLOCKED';

function readStoredVault(): EncryptedVaultRecord | null {
  try {
    const raw = localStorage.getItem(VAULT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as EncryptedVaultRecord;
    if (parsed && parsed.ciphertext && parsed.salt && parsed.iv) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export const useWallet = () => {
  const [vaultStatus, setVaultStatus] = useState<VaultStatus>('LOADING');
  const [storedMeta, setStoredMeta] = useState<{ walletLabel: string; createdAt: number } | null>(null);
  const [wallet, setWallet] = useState<WalletAccount | null>(null);

  const activePinRef = useRef<string | null>(null);
  const activeMnemonicRef = useRef<string | null>(null);
  const persistTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const existing = readStoredVault();
    if (existing) {
      setStoredMeta({ walletLabel: existing.walletLabel, createdAt: existing.createdAt });
      setVaultStatus('LOCKED');
    } else {
      setVaultStatus('NO_WALLET');
    }
  }, []);

  const persistVaultNow = useCallback(async (account: WalletAccount) => {
    const pin = activePinRef.current;
    const mnemonic = activeMnemonicRef.current;
    if (!pin || !mnemonic) return;
    try {
      const encrypted = await encryptVaultPayload({ mnemonic, account }, pin);
      localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(encrypted));
      setStoredMeta({ walletLabel: account.label, createdAt: account.createdAt });
    } catch (err) {
      console.error('Vault encryption error:', err);
    }
  }, []);

  useEffect(() => {
    if (vaultStatus !== 'UNLOCKED' || !wallet) return;
    if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
    persistTimerRef.current = window.setTimeout(() => {
      void persistVaultNow(wallet);
    }, 250);
    return () => {
      if (persistTimerRef.current) window.clearTimeout(persistTimerRef.current);
    };
  }, [wallet, vaultStatus, persistVaultNow]);

  const generateNewSeed = useCallback(async () => {
    return generateTrustWalletMnemonic();
  }, []);

  const createWallet = useCallback(
    async (mnemonic: string, pin: string, label = 'کیف پول Trust Core') => {
      const valid = await validateTrustWalletMnemonic(mnemonic);
      if (!valid) {
        throw new Error('عبارت بازیابی واردشده طبق استاندارد BIP-39 تراست ولت معتبر نیست.');
      }
      if (pin.trim().length < 4) {
        throw new Error('رمز عبور امنیتی باید حداقل ۴ کاراکتر باشد.');
      }

      const normalized = mnemonic.trim().toLowerCase().replace(/\s+/g, ' ');
      const { walletId, accounts } = await deriveAllWalletCoreAccounts(normalized);

      const newAccount: WalletAccount = {
        walletId,
        label: label.trim() || 'کیف پول Trust Core',
        coreEngine: '@trustwallet/wallet-core (WASM)',
        createdAt: Date.now(),
        accounts,
        customPools: {},
        notifications: [
          {
            id: crypto.randomUUID(),
            title: 'کیف پول رسمی Trust Wallet Core ایجاد شد',
            message: 'آدرس‌های BIP-44/84 چندزنجیره‌ای توسط باینری WASM تراست ولت ساخته و رمزنگاری شدند.',
            read: false,
            timestamp: Date.now(),
          },
        ],
      };

      activePinRef.current = pin;
      activeMnemonicRef.current = normalized;
      await persistVaultNow(newAccount);
      setWallet(newAccount);
      setVaultStatus('UNLOCKED');
      return newAccount;
    },
    [persistVaultNow]
  );

  const unlockWallet = useCallback(async (pin: string) => {
    const existing = readStoredVault();
    if (!existing) throw new Error('هیچ کیف پول ذخیره‌شده‌ای یافت نشد.');
    try {
      const decrypted = await decryptVaultPayload(existing, pin);
      activePinRef.current = pin;
      activeMnemonicRef.current = decrypted.mnemonic;
      setWallet(decrypted.account);
      setVaultStatus('UNLOCKED');
      return decrypted.account;
    } catch {
      throw new Error('رمز عبور نادرست است یا صندوق آسیب دیده است.');
    }
  }, []);

  const lockWallet = useCallback(() => {
    if (wallet) void persistVaultNow(wallet);
    activePinRef.current = null;
    activeMnemonicRef.current = null;
    setWallet(null);
    setVaultStatus('LOCKED');
  }, [wallet, persistVaultNow]);

  const revealMnemonic = useCallback(async (pin: string): Promise<string> => {
    const existing = readStoredVault();
    if (!existing) throw new Error('کیف پول یافت نشد.');
    try {
      const decrypted = await decryptVaultPayload(existing, pin);
      return decrypted.mnemonic;
    } catch {
      throw new Error('رمز عبور تایید نشد.');
    }
  }, []);

  const exportEncryptedBackup = useCallback((): string => {
    const existing = readStoredVault();
    if (!existing) throw new Error('فایل صندوق یافت نشد.');
    return JSON.stringify(existing, null, 2);
  }, []);

  const importEncryptedBackup = useCallback(async (backupJson: string, pin: string) => {
    let parsed: EncryptedVaultRecord;
    try {
      parsed = JSON.parse(backupJson) as EncryptedVaultRecord;
      if (!parsed.ciphertext || !parsed.iv || !parsed.salt) {
        throw new Error('ساختار فایل پشتیبان نامعتبر است.');
      }
    } catch {
      throw new Error('فایل JSON پشتیبان معتبر نیست.');
    }

    try {
      const decrypted = await decryptVaultPayload(parsed, pin);
      activePinRef.current = pin;
      activeMnemonicRef.current = decrypted.mnemonic;
      localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(parsed));
      setStoredMeta({ walletLabel: decrypted.account.label, createdAt: decrypted.account.createdAt });
      setWallet(decrypted.account);
      setVaultStatus('UNLOCKED');
      return decrypted.account;
    } catch {
      throw new Error('رمز عبور برای بازگشایی فایل پشتیبان صحیح نیست.');
    }
  }, []);

  const resetLocalVault = useCallback(() => {
    localStorage.removeItem(VAULT_STORAGE_KEY);
    activePinRef.current = null;
    activeMnemonicRef.current = null;
    setWallet(null);
    setStoredMeta(null);
    setVaultStatus('NO_WALLET');
  }, []);

  const saveLastActiveCoin = useCallback((ticker: string) => {
    setWallet((prev) => {
      if (!prev || prev.lastActiveTicker === ticker) return prev;
      return { ...prev, lastActiveTicker: ticker };
    });
  }, []);

  const signAndBroadcast = useCallback(
    async (params: {
      ticker: string;
      coinKey: WalletCoreCoinKey;
      toAddress: string;
      amountEthOrCoin: string;
      pinConfirm: string;
      chainId?: number;
      rpcEndpoint?: string;
      networkLayer: string;
    }): Promise<PersistentTransferRecord> => {
      if (!wallet || !activeMnemonicRef.current) {
        throw new Error('کیف پول قفل است.');
      }
      if (params.pinConfirm !== activePinRef.current) {
        throw new Error('رمز تایید تراکنش صحیح نیست.');
      }
      const isAddrValid = await validateAddressWithWalletCore(params.coinKey, params.toAddress);
      if (!isAddrValid) {
        throw new Error('آدرس مقصد توسط اعتبارسنج رسمی Trust Wallet Core تایید نشد.');
      }
      const numericAmount = Number(params.amountEthOrCoin);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        throw new Error('مقدار انتقال باید بزرگ‌تر از صفر باشد.');
      }

      const derivedAccount = wallet.accounts[params.coinKey];
      const isEvm =
        params.coinKey === 'ethereum' ||
        params.coinKey === 'ethereumClassic' ||
        params.coinKey === 'confluxeSpace';

      let rawSignedHex = '';
      if (isEvm) {
        const rpcState = await fetchLiveRpcBalance(
          params.ticker,
          params.coinKey,
          derivedAccount.address,
          params.rpcEndpoint
        );
        const nonce = rpcState.nonce ?? 0;
        const gasPriceWei = BigInt(rpcState.gasPriceWei || '1000000000');
        const amountWei = BigInt(Math.floor(numericAmount * 1e9)) * 1000000000n;
        rawSignedHex = await signEvmTransactionWithCore({
          mnemonic: activeMnemonicRef.current,
          coinKey: params.coinKey,
          chainId: params.chainId || 11155111,
          nonce,
          gasPriceWei,
          gasLimit: 21000n,
          toAddress: params.toAddress,
          amountWei,
        });
      } else {
        const signedIntent = await signUtxoIntentWithCore(
          activeMnemonicRef.current,
          params.coinKey,
          params.toAddress,
          params.amountEthOrCoin
        );
        rawSignedHex = signedIntent.signatureHex;
      }

      const broadcastResult = await broadcastSignedTransaction({
        walletId: wallet.walletId,
        ticker: params.ticker,
        networkLayer: params.networkLayer,
        fromAddress: derivedAccount.address,
        toAddress: params.toAddress,
        amount: params.amountEthOrCoin,
        rawSignedHex,
        rpcEndpoint: params.rpcEndpoint || '',
        isEvm,
      });

      setWallet((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          notifications: [
            {
              id: crypto.randomUUID(),
              title: `تراکنش ${params.ticker} (${broadcastResult.status})`,
              message:
                broadcastResult.status === 'BROADCASTED'
                  ? `تراکنش با هش ${broadcastResult.txHash.slice(0, 14)}... روی ${params.networkLayer} پخش شد.`
                  : broadcastResult.errorMessage || 'تراکنش توسط Trust Wallet Core امضا و در سرور ثبت شد.',
              read: false,
              timestamp: Date.now(),
            },
            ...prev.notifications,
          ].slice(0, 30),
        };
      });

      return broadcastResult;
    },
    [wallet]
  );

  const addCustomPool = useCallback((coinId: string, pool: PoolInfo) => {
    setWallet((prev) => {
      if (!prev) return prev;
      const map = prev.customPools || {};
      return {
        ...prev,
        customPools: {
          ...map,
          [coinId]: [pool, ...(map[coinId] || [])],
        },
      };
    });
  }, []);

  const removeCustomPool = useCallback((coinId: string, poolId: string) => {
    setWallet((prev) => {
      if (!prev) return prev;
      const map = prev.customPools || {};
      return {
        ...prev,
        customPools: {
          ...map,
          [coinId]: (map[coinId] || []).filter((p) => p.id !== poolId),
        },
      };
    });
  }, []);

  const markNotificationsRead = useCallback(() => {
    setWallet((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        notifications: prev.notifications.map((n) => ({ ...n, read: true })),
      };
    });
  }, []);

  return {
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
  };
};