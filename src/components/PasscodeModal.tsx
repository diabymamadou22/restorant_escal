import React, { useCallback, useEffect, useState } from 'react';
import { Delete, Lock, X } from 'lucide-react';
import type { AccessRole } from '../types';
import { PASSCODE_LENGTH, verifyRolePasscode } from '../lib/passcodes';

interface PasscodeModalProps {
  onSuccess: (role: AccessRole) => void;
  onClose: () => void;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const PasscodeModal: React.FC<PasscodeModalProps> = ({ onSuccess, onClose }) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);

  const verify = useCallback(
    (value: string) => {
      const matchedRole = verifyRolePasscode(value);
      if (matchedRole) {
        setError(false);
        onSuccess(matchedRole);
      } else {
        setError(true);
        setTimeout(() => {
          setCode('');
        }, 350);
      }
    },
    [onSuccess]
  );

  const appendDigit = useCallback(
    (digit: string) => {
      setError(false);
      setCode((prev) => {
        if (prev.length >= PASSCODE_LENGTH) return prev;
        const next = prev + digit;
        if (next.length === PASSCODE_LENGTH) {
          setTimeout(() => verify(next), 80);
        }
        return next;
      });
    },
    [verify]
  );

  const removeDigit = useCallback(() => {
    setError(false);
    setCode((prev) => prev.slice(0, -1));
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === 'Backspace') {
        removeDigit();
      } else if (/^[0-9]$/.test(e.key)) {
        appendDigit(e.key);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [appendDigit, removeDigit, onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 backdrop-blur-xs p-4">
      <div className="w-full max-w-xs bg-white rounded-3xl border border-[#E2E8F0] shadow-2xl overflow-hidden">
        <div className="relative px-6 pt-6 pb-4 text-center">
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="absolute top-4 right-4 w-8 h-8 rounded-full bg-[#F1F5F9] text-[#475569] flex items-center justify-center hover:bg-[#E2E8F0] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="w-12 h-12 rounded-full bg-[#ECFDF5] text-[#059669] flex items-center justify-center mx-auto mb-3">
            <Lock className="w-5 h-5" />
          </div>
          <h2 className="font-display text-2xl font-semibold text-[#1E293B]">
            Code équipe
          </h2>
          <p className="text-xs text-[#64748B] mt-1">
            Admin · Caissier
          </p>

          {/* Dots indicator */}
          <div className="flex items-center justify-center gap-3 mt-5 mb-2">
            {Array.from({ length: PASSCODE_LENGTH }).map((_, idx) => {
              const filled = idx < code.length;
              return (
                <span
                  key={idx}
                  className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                    error
                      ? 'bg-[#EF4444] scale-110'
                      : filled
                      ? 'bg-[#059669] scale-110'
                      : 'bg-[#E2E8F0]'
                  }`}
                />
              );
            })}
          </div>

          <div className="h-5">
            {error && (
              <p className="text-xs font-medium text-[#DC2626]">
                Code incorrect
              </p>
            )}
          </div>
        </div>

        {/* Numeric keypad */}
        <div className="px-6 pb-6 grid grid-cols-3 gap-2.5">
          {DIGITS.map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => appendDigit(digit)}
              className="h-14 rounded-2xl bg-[#F4F7F5] hover:bg-[#ECFDF5] active:scale-95 text-[#1E293B] hover:text-[#065F46] font-mono text-xl font-semibold transition-all"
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
            className="h-14 rounded-2xl text-xs font-semibold text-[#64748B] hover:bg-[#F8FAFC] transition-colors"
          >
            Effacer
          </button>
          <button
            type="button"
            onClick={() => appendDigit('0')}
            className="h-14 rounded-2xl bg-[#F4F7F5] hover:bg-[#ECFDF5] active:scale-95 text-[#1E293B] hover:text-[#065F46] font-mono text-xl font-semibold transition-all"
          >
            0
          </button>
          <button
            type="button"
            onClick={removeDigit}
            aria-label="Supprimer un chiffre"
            className="h-14 rounded-2xl text-[#475569] hover:bg-[#F8FAFC] active:scale-95 flex items-center justify-center transition-all"
          >
            <Delete className="w-5 h-5" />
          </button>
        </div>
      </div>
    </div>
  );
};
