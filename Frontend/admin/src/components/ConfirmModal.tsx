'use client';

import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'danger' | 'warning' | 'primary';
  loading?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export default function ConfirmModal({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy bỏ',
  variant = 'primary',
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  if (!open) return null;

  const iconBoxClass =
    variant === 'danger'
      ? 'bg-danger-bg text-danger border-danger-border'
      : variant === 'warning'
        ? 'bg-warning-bg text-warning border-warning-border'
        : 'bg-info-bg text-info border-info-border';

  const confirmBtnClass =
    variant === 'danger'
      ? 'bg-danger hover:bg-red-800 text-white'
      : variant === 'warning'
        ? 'bg-amber-600 hover:bg-amber-700 text-white'
        : 'bg-primary hover:bg-primary-active text-on-primary';

  return (
    <div className="fixed inset-0 z-50 bg-ink/50 backdrop-blur-xs flex items-center justify-center p-4 animate-backdrop-in">
      <div className="bg-canvas border border-hairline rounded-lg w-full max-w-md p-6 space-y-5 shadow-overlay animate-modal-in">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-full border flex items-center justify-center shrink-0 ${iconBoxClass}`}
            >
              {variant === 'danger' || variant === 'warning' ? (
                <AlertTriangle className="w-5 h-5" />
              ) : variant === 'primary' ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <Info className="w-5 h-5" />
              )}
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-semibold text-ink">{title}</h3>
              <p className="text-xs text-muted leading-relaxed">{description}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="text-subtle hover:text-ink p-1 rounded-sm"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-hairline">
          <button
            type="button"
            onClick={onCancel}
            disabled={loading}
            className="h-9 px-4 rounded-md border border-hairline bg-canvas hover:bg-surface-soft text-ink text-xs font-medium disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={loading}
            className={`h-9 px-4 rounded-md text-xs font-medium transition-colors disabled:opacity-50 ${confirmBtnClass}`}
          >
            {loading ? 'Đang xử lý...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
