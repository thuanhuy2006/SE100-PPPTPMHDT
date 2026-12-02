'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { MoreVertical } from 'lucide-react';

export interface RowActionItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onClick?: () => void;
  href?: string;
  variant?: 'default' | 'primary' | 'danger' | 'warning' | 'success';
  disabled?: boolean;
  dividerBefore?: boolean;
}

interface RowActionMenuProps {
  header?: string;
  ariaLabel?: string;
  items: RowActionItem[];
}

const VARIANT_CLASSES: Record<NonNullable<RowActionItem['variant']>, string> = {
  default: 'text-ink hover:bg-surface-soft',
  primary: 'text-info hover:bg-info-bg/60',
  success: 'text-success hover:bg-success-bg/60',
  warning: 'text-warning hover:bg-warning-bg/60',
  danger: 'text-danger hover:bg-danger-bg/60',
};

export default function RowActionMenu({
  header,
  ariaLabel = 'Mở danh sách thao tác',
  items,
}: RowActionMenuProps) {
  const [menuPos, setMenuPos] = useState<{
    top: number;
    right: number;
    openUp: boolean;
  } | null>(null);

  useEffect(() => {
    if (!menuPos) return;
    const close = () => setMenuPos(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [menuPos]);

  const visibleItems = items.filter(Boolean);
  if (visibleItems.length === 0) {
    return <span className="text-subtle px-2">--</span>;
  }

  const handleToggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    if (menuPos) {
      setMenuPos(null);
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const estimatedHeight = visibleItems.length * 36 + (header ? 34 : 12);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUp = spaceBelow < estimatedHeight + 16;
    setMenuPos({
      top: openUp ? rect.top - 6 : rect.bottom + 6,
      right: window.innerWidth - rect.right,
      openUp,
    });
  };

  return (
    <>
      <button
        type="button"
        onClick={handleToggle}
        aria-label={ariaLabel}
        aria-expanded={!!menuPos}
        title="Thao tác"
        className={`w-8 h-8 rounded-sm border inline-flex items-center justify-center transition-colors ${
          menuPos
            ? 'bg-ink text-white border-ink'
            : 'bg-canvas border-hairline text-muted hover:text-ink hover:bg-surface-soft'
        }`}
      >
        <MoreVertical className="w-4 h-4" />
      </button>

      {menuPos &&
        typeof document !== 'undefined' &&
        createPortal(
          <>
            <div
              className="fixed inset-0 z-[80]"
              onMouseDown={() => setMenuPos(null)}
            />
            <div
              role="menu"
              style={{
                position: 'fixed',
                top: menuPos.top,
                right: menuPos.right,
                transform: menuPos.openUp ? 'translateY(-100%)' : undefined,
              }}
              className="z-[90] w-48 bg-canvas border border-hairline rounded-md shadow-overlay py-1.5 text-xs animate-dropdown-in"
            >
              {header && (
                <div className="px-3 py-1.5 border-b border-hairline text-[11px] font-mono font-semibold text-muted truncate">
                  {header}
                </div>
              )}

              {visibleItems.map((item) => {
                const variantClass = VARIANT_CLASSES[item.variant || 'default'];
                const dividerClass = item.dividerBefore
                  ? 'border-t border-hairline mt-1 pt-2'
                  : '';

                if (item.href && !item.disabled) {
                  return (
                    <Link
                      key={item.key}
                      role="menuitem"
                      href={item.href}
                      onClick={() => setMenuPos(null)}
                      className={`w-full px-3 py-2 text-left flex items-center gap-2 font-medium transition-colors ${variantClass} ${dividerClass}`}
                    >
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </Link>
                  );
                }

                return (
                  <button
                    key={item.key}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={() => {
                      setMenuPos(null);
                      item.onClick?.();
                    }}
                    className={`w-full px-3 py-2 text-left flex items-center gap-2 font-medium transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${variantClass} ${dividerClass}`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}
