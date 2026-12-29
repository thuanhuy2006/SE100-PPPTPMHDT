'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  closeDisabled?: boolean;
  maxWidthClass?: string;
  children: React.ReactNode;
}

export default function Modal({
  open,
  onClose,
  closeDisabled = false,
  maxWidthClass = 'max-w-md',
  children,
}: ModalProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !closeDisabled) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, closeDisabled, onClose]);

  if (!mounted || !open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-ink/55 backdrop-blur-xs flex items-center justify-center p-4 animate-backdrop-in"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !closeDisabled) {
          onClose();
        }
      }}
    >
      {/* Nội dung cao hơn màn hình thì cuộn bên trong, để tiêu đề và nút bấm không bị cắt */}
      <div
        role="dialog"
        aria-modal="true"
        className={`w-full ${maxWidthClass} animate-modal-in [&>*]:max-h-[calc(100dvh-2rem)] [&>*]:overflow-y-auto`}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}
