import React, { useCallback, useEffect, useState } from 'react';
import { Delete, Lock, X } from 'lucide-react';

const PASSCODE_LENGTH = 5;
const PASSCODE_SALT = 'table-et-feu:';
const EXPECTED_HASH_HEX = '1b3cd4d413addac49d0a83064791fda950f3f0a65d71f29cf07acaf6d7827a9f';

// Compact pure-JS SHA-256 so verification works on HTTPS, localhost, offline PWA, and LAN HTTP tablets
function sha256Hex(ascii: string): string {
  const rightRotate = (value: number, amount: number) => (value >>> amount) | (value << (32 - amount));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = '';
  const words: number[] = [];
  const asciiBitLength = ascii.length * 8;
  const hash: number[] = [];
  const k: number[] = [];
  let primeCounter = 0;

  const isComposite: Record<number, boolean> = {};
  for (let candidate = 2; primeCounter < 64; candidate++) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = true;
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter++] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
    }
  }

  ascii += '\x80';
  while ((ascii.length % 64) - 56) ascii += '\x00';
  for (let i = 0; i < ascii.length; i++) {
    const j = ascii.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length; ) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i++) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash.unshift((temp1 + temp2) | 0);
      hash[4] = (hash[4] + temp1) | 0;
      hash.pop();
    }
    for (let i = 0; i < 8; i++) hash[i] = (hash[i] + oldHash[i]) | 0;
  }

  for (let i = 0; i < 8; i++) {
    for (let j = 3; j + 1; j--) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

interface PasscodeModalProps {
  onSuccess: () => void;
  onClose: () => void;
}

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export const PasscodeModal: React.FC<PasscodeModalProps> = ({ onSuccess, onClose }) => {
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);

  const verify = useCallback(
    (value: string) => {
      const digest = sha256Hex(`${PASSCODE_SALT}${value}`);
      if (constantTimeEqual(digest, EXPECTED_HASH_HEX)) {
        setError(false);
        onSuccess();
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
