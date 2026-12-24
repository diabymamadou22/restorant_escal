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
        <div className="min-h-screen bg-[#F4F7F5] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-white border border-[#E2E8F0] rounded-3xl p-6 space-y-4 shadow-[0_8px_30px_-8px_rgba(15,23,42,0.08)]">
            <h2 className="font-display text-2xl font-semibold text-[#1E293B]">
              Interruption temporaire
            </h2>
            <p className="text-sm text-[#64748B]">
              Vos données enregistrées sont conservées.
            </p>
            <div className="text-xs font-mono bg-[#F8FAFC] border border-[#E2E8F0] text-[#475569] p-3 rounded-2xl break-words">
              {detail}
            </div>
            <button
              onClick={() => window.location.reload()}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-full bg-[#059669] text-white text-sm font-medium hover:bg-[#047857] transition-colors"
            >
              <RefreshCw className="w-4 h-4" />
              Recharger
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
