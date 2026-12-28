'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import Highlight from '@/components/Highlight';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
}

interface ToastContextValue {
  showToast: (toast: Omit<ToastItem, 'id'>) => void;
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  warning: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      setTimeout(() => dismiss(id), 4300);
    },
    [dismiss],
  );

  const value: ToastContextValue = {
    showToast,
    success: (title, description) => showToast({ variant: 'success', title, description }),
    error: (title, description) => showToast({ variant: 'error', title, description }),
    warning: (title, description) => showToast({ variant: 'warning', title, description }),
    info: (title, description) => showToast({ variant: 'info', title, description }),
  };

  const styles: Record<
    ToastVariant,
    { border: string; iconBg: string; bar: string; Icon: React.ElementType }
  > = {
    success: {
      border: 'border-success-border',
      iconBg: 'bg-success-bg text-success',
      bar: 'bg-success-border',
      Icon: CheckCircle2,
    },
    error: {
      border: 'border-danger-border',
      iconBg: 'bg-danger-bg text-danger',
      bar: 'bg-danger',
      Icon: AlertCircle,
    },
    warning: {
      border: 'border-warning-border',
      iconBg: 'bg-warning-bg text-warning',
      bar: 'bg-warning-border',
      Icon: AlertTriangle,
    },
    info: {
      border: 'border-info-border',
      iconBg: 'bg-info-bg text-info',
      bar: 'bg-info-border',
      Icon: Info,
    },
  };

  return (
    <ToastContext.Provider value={value}>
      {children}

      {/* Floating Toast Stack */}
      <div
        aria-live="polite"
        className="fixed bottom-5 right-5 z-[110] flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((t) => {
          const cfg = styles[t.variant];
          const Icon = cfg.Icon;
          return (
            <div
              key={t.id}
              className={`pointer-events-auto relative overflow-hidden bg-canvas border ${cfg.border} rounded-md shadow-overlay p-3.5 flex items-start gap-3 animate-toast-in`}
            >
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${cfg.iconBg}`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 pr-4">
                <p className="text-xs font-semibold text-ink leading-snug">{t.title}</p>
                {t.description && (
                  <p className="text-[11px] text-muted mt-0.5 leading-relaxed">
                    <Highlight>{t.description}</Highlight>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="absolute top-2.5 right-2.5 text-subtle hover:text-ink p-0.5 rounded-sm"
                aria-label="Đóng thông báo"
              >
                <X className="w-3.5 h-3.5" />
              </button>
              <div className={`absolute bottom-0 left-0 h-0.5 ${cfg.bar} animate-toast-progress`} />
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      showToast: () => {},
      success: () => {},
      error: () => {},
      warning: () => {},
      info: () => {},
    };
  }
  return ctx;
}
