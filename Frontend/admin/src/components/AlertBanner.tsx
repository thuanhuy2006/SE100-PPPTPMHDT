'use client';

import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info } from 'lucide-react';
import Highlight from '@/components/Highlight';

interface AlertBannerProps {
  variant: 'info' | 'success' | 'warning' | 'danger';
  title?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
}

export function AlertBanner({ variant, title, children, action }: AlertBannerProps) {
  const map = {
    info: {
      box: 'bg-info-bg/70 border-info-border text-info',
      Icon: Info,
    },
    success: {
      box: 'bg-success-bg/80 border-success-border text-success',
      Icon: CheckCircle2,
    },
    warning: {
      box: 'bg-warning-bg/80 border-warning-border text-warning',
      Icon: AlertTriangle,
    },
    danger: {
      box: 'bg-danger-bg/80 border-danger-border text-danger',
      Icon: AlertCircle,
    },
  };
  const { box, Icon } = map[variant];

  return (
    <div
      role="alert"
      className={`p-3.5 rounded-md border text-xs flex items-start justify-between gap-3 animate-page-enter ${box}`}
    >
      <div className="flex items-start gap-2.5">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="space-y-0.5 leading-relaxed">
          {title && <strong className="block font-semibold">{title}</strong>}
          <div>
            <Highlight>{children}</Highlight>
          </div>
        </div>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function ValidationMessage({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="text-[11px] text-danger font-medium flex items-center gap-1 mt-1 animate-page-enter">
      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
      <span>
        <Highlight>{message}</Highlight>
      </span>
    </p>
  );
}
