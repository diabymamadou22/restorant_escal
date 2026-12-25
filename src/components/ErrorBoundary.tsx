import React from 'react';
import { RefreshCw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Une erreur inattendue est survenue.',
    };
  }

  override componentDidCatch(error: Error): void {
    console.error('Application ErrorBoundary:', error);
  }

  override render() {
    if (this.state.hasError) {
      let detail = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          detail = `Accès base de données : ${parsed.error} (${parsed.operationType} ${parsed.path || ''})`;
        }
      } catch {
        // Plain text error
      }

      return (
        <div className="min-h-screen bg-[#F4F7F5] flex items-center justify-center p-3">
          <div className="max-w-sm w-full bg-white border border-[#E2E8F0] rounded-2xl p-4 space-y-2.5 shadow-sm">
            <h2 className="font-display text-lg font-semibold text-[#1E293B]">
              Interruption temporaire
            </h2>
            <div className="text-[11px] font-mono bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] p-2 rounded-xl break-words">
              {detail}
            </div>
            <button
              onClick={() => window.location.reload()}
              className="w-full h-9 flex items-center justify-center gap-1.5 rounded-full bg-[#059669] text-white text-xs font-semibold hover:bg-[#047857]"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Recharger
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
