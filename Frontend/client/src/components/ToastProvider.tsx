'use client';

import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertCircle, AlertTriangle, Info, X } from 'lucide-react';
import Highlight from '@/components/Highlight';
import { useLanguage } from '@/i18n/LanguageContext';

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
  const { t: dict } = useLanguage();

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (toast: Omit<ToastItem, 'id'>) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
      setTimeout(() => dismiss(id), 4200);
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
      border: 'border-[#12a05c]/30',
      iconBg: 'bg-[#12a05c]/15 text-[#0F884E]',
      bar: 'bg-[#12a05c]',
      Icon: CheckCircle2,
    },
    error: {
      border: 'border-rose-200',
      iconBg: 'bg-rose-50 text-rose-600',
      bar: 'bg-rose-500',
      Icon: AlertCircle,
    },
    warning: {
      border: 'border-[#ffc709]',
      iconBg: 'bg-[#ffc709]/25 text-[#7A5100]',
      bar: 'bg-[#ffc709]',
      Icon: AlertTriangle,
    },
    info: {
      border: 'border-sky-200',
      iconBg: 'bg-sky-50 text-sky-600',
      bar: 'bg-sky-500',
      Icon: Info,
    },
  };

  return (
    <ToastContext.Provider value={value}>
      {children}

      <div
        aria-live="polite"
        className="fixed bottom-5 right-5 z-[100] flex flex-col gap-2.5 w-full max-w-sm pointer-events-none px-4 sm:px-0"
      >
        {toasts.map((t) => {
          const cfg = styles[t.variant];
          const Icon = cfg.Icon;
          return (
            <div
              key={t.id}
              className={`pointer-events-auto relative overflow-hidden bg-white border ${cfg.border} rounded-2xl shadow-[0_14px_40px_rgba(20,20,25,0.14)] p-4 flex items-start gap-3 animate-toast-in`}
            >
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${cfg.iconBg}`}
              >
                <Icon className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1 pr-5">
                <p className="text-sm font-bold text-[#141419] leading-snug">{t.title}</p>
                {t.description && (
                  <p className="text-xs text-[#6a6a74] mt-0.5 leading-relaxed">
                    <Highlight>{t.description}</Highlight>
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                className="absolute top-3 right-3 text-[#8a8a94] hover:text-[#141419] p-1 rounded-lg transition"
                aria-label={dict.public.toast.close}
              >
                <X className="w-4 h-4" />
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
