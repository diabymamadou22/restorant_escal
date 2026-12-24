import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`min-h-[38px] flex items-center justify-center gap-2 rounded-full border border-[#D1FAE5] bg-[#ECFDF5] text-[#065F46] text-xs font-semibold hover:bg-[#D1FAE5] transition-colors whitespace-nowrap shrink-0 ${
          compact ? 'px-3.5 py-1.5' : 'w-full px-4 py-2'
        }`}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span>Installer</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`min-h-[38px] flex items-center justify-center gap-2 rounded-full border border-[#D1FAE5] bg-[#ECFDF5] text-[#065F46] text-xs font-semibold hover:bg-[#D1FAE5] transition-colors whitespace-nowrap shrink-0 ${
            compact ? 'px-3.5 py-1.5' : 'w-full px-4 py-2'
          }`}
        >
          <Share className="w-3.5 h-3.5 shrink-0" />
          <span>Installer</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 backdrop-blur-xs p-4">
            <div className="w-full max-w-xs rounded-3xl bg-white border border-[#E2E8F0] shadow-xl p-6 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-[#1E293B]">
                  Sur iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="w-8 h-8 flex items-center justify-center rounded-full bg-[#F1F5F9] text-[#475569]"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="space-y-2 text-sm text-[#475569] list-decimal list-inside">
                <li>Appuyez sur <strong>Partager</strong></li>
                <li>Choisissez <strong>Sur l’écran d’accueil</strong></li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[42px] rounded-full bg-[#059669] text-white text-sm font-semibold hover:bg-[#047857]"
              >
                OK
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
