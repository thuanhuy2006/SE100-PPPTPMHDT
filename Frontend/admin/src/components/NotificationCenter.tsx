'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  X,
  CheckCheck,
  AlertTriangle,
  KeyRound,
  Navigation,
  ShieldAlert,
  Truck,
  ArrowRight,
} from 'lucide-react';

export interface NotificationEntry {
  id: string;
  category: 'ALERT' | 'OPERATIONS' | 'FLEET';
  severity: 'danger' | 'warning' | 'info';
  title: string;
  message: string;
  timeLabel: string;
  href: string;
  actionLabel: string;
}

interface NotificationCenterProps {
  items: NotificationEntry[];
}

export default function NotificationCenter({ items }: NotificationCenterProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'ALL' | 'ALERT' | 'OPERATIONS'>('ALL');
  const [readIds, setReadIds] = useState<string[]>([]);

  const unreadCount = items.filter((i) => !readIds.includes(i.id)).length;

  const filtered = items.filter((i) => {
    if (tab === 'ALL') return true;
    if (tab === 'ALERT') return i.category === 'ALERT' || i.category === 'FLEET';
    return i.category === 'OPERATIONS';
  });

  const markRead = (id: string) => {
    setReadIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
  };

  const markAllRead = () => {
    setReadIds(items.map((i) => i.id));
  };

  const getVisuals = (entry: NotificationEntry) => {
    if (entry.severity === 'danger') {
      return {
        iconBox: 'bg-danger-bg text-danger border-danger-border',
        badge: 'bg-danger-bg text-danger',
        badgeLabel: 'Khẩn cấp',
        Icon: entry.category === 'ALERT' ? ShieldAlert : Navigation,
      };
    }
    if (entry.severity === 'warning') {
      return {
        iconBox: 'bg-warning-bg text-warning border-warning-border',
        badge: 'bg-warning-bg text-warning',
        badgeLabel: 'Điều phối',
        Icon: entry.category === 'FLEET' ? Truck : AlertTriangle,
      };
    }
    return {
      iconBox: 'bg-info-bg text-info border-info-border',
      badge: 'bg-info-bg text-info',
      badgeLabel: 'Vận hành',
      Icon: KeyRound,
    };
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative p-2 text-muted hover:text-ink hover:bg-surface-soft rounded-sm transition-colors"
        title="Trung tâm thông báo"
        aria-label="Mở trung tâm thông báo"
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-danger text-white text-[10px] font-semibold flex items-center justify-center leading-none border-2 border-canvas">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="fixed inset-x-4 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-11 sm:w-[400px] bg-canvas border border-hairline rounded-lg shadow-overlay z-50 overflow-hidden animate-dropdown-in">
            {/* Header */}
            <div className="px-4 py-3 border-b border-hairline flex items-center justify-between bg-surface-soft">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-semibold text-ink">Trung tâm thông báo</h3>
                {unreadCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-danger text-white">
                    {unreadCount} mới
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="text-[11px] font-medium text-link hover:underline inline-flex items-center gap-1"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Đã đọc hết
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="text-subtle hover:text-ink p-1 rounded-sm"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Category Filter Tabs */}
            <div className="px-3 py-2 border-b border-hairline flex items-center gap-1 bg-canvas">
              {(
                [
                  { key: 'ALL', label: `Tất cả (${items.length})` },
                  {
                    key: 'ALERT',
                    label: `Cảnh báo & Điều phối (${items.filter((i) => i.category !== 'OPERATIONS').length})`,
                  },
                  {
                    key: 'OPERATIONS',
                    label: `Vận hành (${items.filter((i) => i.category === 'OPERATIONS').length})`,
                  },
                ] as const
              ).map((t) => (
                <button
                  key={t.key}
                  type="button"
                  onClick={() => setTab(t.key)}
                  className={`px-2.5 py-1 rounded-sm text-[11px] font-medium transition-colors ${
                    tab === t.key
                      ? 'bg-ink text-white'
                      : 'text-muted hover:text-ink hover:bg-surface-soft'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Notification List */}
            <div className="max-h-[380px] overflow-y-auto divide-y divide-hairline">
              {filtered.length === 0 ? (
                <div className="py-10 px-4 text-center text-xs text-subtle">
                  Không có thông báo nào trong mục này.
                </div>
              ) : (
                filtered.map((entry) => {
                  const isUnread = !readIds.includes(entry.id);
                  const vis = getVisuals(entry);
                  const Icon = vis.Icon;
                  return (
                    <Link
                      key={entry.id}
                      href={entry.href}
                      onClick={() => {
                        markRead(entry.id);
                        setOpen(false);
                      }}
                      className={`block p-3.5 transition-colors hover:bg-surface-soft ${
                        isUnread ? 'bg-info-bg/20' : 'bg-canvas'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-8 h-8 rounded-md border flex items-center justify-center shrink-0 mt-0.5 ${vis.iconBox}`}
                        >
                          <Icon className="w-4 h-4" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className={`px-1.5 py-0.5 rounded-xs text-[10px] font-medium ${vis.badge}`}>
                              {vis.badgeLabel}
                            </span>
                            <span className="text-[10px] text-subtle flex items-center gap-1.5">
                              {entry.timeLabel}
                              {isUnread && <span className="w-1.5 h-1.5 rounded-full bg-info-border" />}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-ink leading-snug">{entry.title}</p>
                          <p className="text-[11px] text-muted leading-relaxed">{entry.message}</p>
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-link pt-0.5">
                            {entry.actionLabel}
                            <ArrowRight className="w-3 h-3" />
                          </span>
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
