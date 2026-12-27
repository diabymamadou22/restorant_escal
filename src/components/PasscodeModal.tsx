import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Delete, Loader2, Lock, X } from 'lucide-react';
import type { AccessRole, CashierAccount } from '../types';
import { PASSCODE_LENGTH, verifyPasscodeWithIdentity } from '../lib/passcodes';
import { useTenantId } from '../lib/TenantContext';

interface PasscodeModalProps {
  cashiers?: CashierAccount[];
  syncedHashes?: { admin?: string; cashier?: string };
  loadingConfig?: boolean;
  onSuccess: (role: AccessRole, cashierName?: string) => void;
  onClose: () => void;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const PasscodeModal: React.FC<PasscodeModalProps> = ({
  cashiers,
  syncedHashes,
  loadingConfig = false,
  onSuccess,
  onClose,
}) => {
  const tenantId = useTenantId();
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const verify = useCallback(
    (value: string) => {
      const match = verifyPasscodeWithIdentity(value, cashiers, tenantId, syncedHashes);
      if (match) {
        setError(false);
        onSuccess(match.role, match.cashierName);
      } else {
        setError(true);
        if (timerRef.current !== null) window.clearTimeout(timerRef.current);
        timerRef.current = window.setTimeout(() => setCode(''), 300);
      }
    },
    [cashiers, onSuccess, syncedHashes, tenantId]
  );

  const appendDigit = useCallback(
    (digit: string) => {
      if (loadingConfig) return;
      setError(false);
      setCode((prev) => {
        if (prev.length >= PASSCODE_LENGTH) return prev;
        const next = prev + digit;
        if (next.length === PASSCODE_LENGTH) {
          if (timerRef.current !== null) window.clearTimeout(timerRef.current);
          timerRef.current = window.setTimeout(() => verify(next), 60);
        }
        return next;
      });
    },
    [loadingConfig, verify]
  );

  const removeDigit = useCallback(() => {
    setError(false);
    setCode((prev) => prev.slice(0, -1));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'Backspace') removeDigit();
      else if (/^[0-9]$/.test(e.key)) appendDigit(e.key);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, removeDigit, onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 backdrop-blur-xs p-3">
      <div className="w-full max-w-[270px] bg-white rounded-2xl border border-[#E2E8F0] shadow-2xl overflow-hidden">
        <div className="relative px-4 pt-4 pb-2 text-center">
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="absolute top-2.5 right-2.5 w-7 h-7 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center"
          >
            <X className="w-3.5 h-3.5" />
          </button>

          <div className="w-9 h-9 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center mx-auto mb-1.5">
            <Lock className="w-4 h-4" />
          </div>
          <h2 className="font-display text-lg font-semibold text-[#1E293B]">Code équipe</h2>

          <div className="flex items-center justify-center gap-2.5 mt-3 mb-1">
            {Array.from({ length: PASSCODE_LENGTH }).map((_, idx) => {
              const filled = idx < code.length;
              return (
                <span
                  key={idx}
                  className={`w-3 h-3 rounded-full transition-all ${
                    error ? 'bg-[#EF4444]' : filled ? 'bg-[#059669]' : 'bg-[#E2E8F0]'
                  }`}
                />
              );
            })}
          </div>
          <div className="h-4 flex items-center justify-center">
            {loadingConfig ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#64748B]">
                <Loader2 className="w-3 h-3 animate-spin text-[#059669]" />
                Chargement…
              </span>
            ) : error ? (
              <p className="text-[11px] font-medium text-[#DC2626]">Incorrect</p>
            ) : null}
          </div>
        </div>

        <div className="px-3 pb-3 grid grid-cols-3 gap-1.5">
          {DIGITS.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => appendDigit(digit)}
              className="h-11 rounded-xl bg-[#F4F7F5] hover:bg-[#ECFDF5] active:scale-95 text-[#1E293B] font-mono text-lg font-semibold"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setError(false);
              setCode('');
            }}
            className="h-11 rounded-xl text-[11px] font-semibold text-[#64748B] hover:bg-[#F8FAFC]"
          >
            Effacer
          </button>
          <button
            type="button"
            onClick={() => appendDigit('0')}
            className="h-11 rounded-xl bg-[#F4F7F5] hover:bg-[#ECFDF5] active:scale-95 text-[#1E293B] font-mono text-lg font-semibold"
          >
            0
          </button>
          <button
            type="button"
            onClick={removeDigit}
            aria-label="Supprimer"
            className="h-11 rounded-xl text-[#475569] hover:bg-[#F8FAFC] flex items-center justify-center"
          >
            <Delete className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
