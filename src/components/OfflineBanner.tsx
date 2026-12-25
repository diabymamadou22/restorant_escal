import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="no-print bg-[#FEF3C7] border-b border-[#FDE68A] text-[#92400E] px-2 py-1 text-[11px] font-medium flex items-center justify-center gap-1.5"
    >
      <WifiOff className="w-3 h-3 shrink-0" />
      <span>Hors-ligne — sauvegardé localement, sync auto</span>
    </div>
  );
};
