'use client';

import React, { useEffect, useState } from 'react';
import { Search, RefreshCw, ShieldCheck, Lock, Unlock } from 'lucide-react';
import {
  fetchCustomers,
  updateCustomerKyc,
  toggleCustomerRestriction,
} from '@/services/customer.service';
import { getAdminUser } from '@/services/api-client';
import { KYC_STATUS_META, StatusBadge } from '@/lib/labels';
import ConfirmModal from '@/components/ConfirmModal';
import type { Customer, KycStatus } from '@shared/types';

export default function CustomersAdminPage() {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [canRestrict, setCanRestrict] = useState(false);
  const [restrictTarget, setRestrictTarget] = useState<Customer | null>(null);

  useEffect(() => {
    const role = getAdminUser()?.role;
    setCanRestrict(role === 'ADMIN' || role === 'MANAGER');
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      setCustomers((await fetchCustomers(search)) || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [search]);

  const notify = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const handleVerifyKyc = async (c: Customer, nextStatus: KycStatus) => {
    await updateCustomerKyc(c.customer_id, nextStatus);
    notify(`Đã cập nhật KYC cho ${c.full_name} -> ${nextStatus}`);
    loadData();
  };

  const handleToggleRestrict = async (c: Customer) => {
    await toggleCustomerRestriction(c.customer_id, !c.is_restricted);
    notify(
      !c.is_restricted
        ? `Đã tạm khóa quyền thuê xe của ${c.full_name}`
        : `Đã mở khóa quyền thuê xe cho ${c.full_name}`,
    );
    loadData();
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Khách hàng & Xác minh KYC
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Đối chiếu CCCD/Hộ chiếu, hạng bằng lái xe và kiểm soát trạng thái hạn chế công nợ
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative w-64">
            <Search className="w-4 h-4 text-subtle absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, SĐT, số CCCD..."
              className="w-full h-10 pl-9 pr-3 text-xs bg-canvas border border-hairline rounded-md text-ink"
            />
          </div>
          <button
            onClick={loadData}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {toast && (
        <div className="p-3 rounded-sm bg-success-bg border border-success-border text-success text-xs font-medium">
          {toast}
        </div>
      )}

      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Khách hàng</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Giấy tờ (CCCD / GPLX)</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái KYC</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Quyền thuê xe</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {customers.map((c) => (
                <tr key={c.customer_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-3 py-3 text-left text-xs max-w-[230px]">
                    <div className="font-medium text-ink truncate" title={c.full_name}>
                      {c.full_name}
                    </div>
                    <div className="text-[11px] text-subtle truncate mt-0.5" title={`${c.phone} · ${c.email || '--'}`}>
                      <span className="font-mono tabular-nums text-body">{c.phone}</span> &middot; {c.email || '--'}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                    <div className="text-ink font-mono tabular-nums">
                      <span className="font-sans text-muted">{c.id_type === 'PASSPORT' ? 'Hộ chiếu' : 'CCCD'}:</span>{' '}
                      <span className="font-medium">{c.id_number}</span>
                    </div>
                    <div className="text-[11px] text-subtle font-mono tabular-nums mt-0.5">
                      <span className="font-sans">
                        GPLX {c.license_class === 'INTERNATIONAL' ? 'Quốc tế (IDP)' : c.license_class || '--'}:
                      </span>{' '}
                      {c.license_number ? (
                        <span className="text-body">{c.license_number}</span>
                      ) : (
                        <span className="font-sans text-warning font-medium">Chưa nộp</span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                    <StatusBadge meta={KYC_STATUS_META[c.kyc_status || 'PENDING']} />
                  </td>
                  <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                    {c.is_restricted ? (
                      <StatusBadge
                        meta={{
                          label: 'Đang bị khóa',
                          className: 'bg-danger-bg text-danger border-danger-border',
                          dotClass: 'bg-danger',
                        }}
                      />
                    ) : (
                      <StatusBadge
                        meta={{
                          label: 'Hợp lệ',
                          className: 'bg-success-bg text-success border-success-border',
                          dotClass: 'bg-success-border',
                        }}
                      />
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-1.5">
                      {c.kyc_status !== 'ORIGINAL_VERIFIED' && (
                        <button
                          onClick={() => handleVerifyKyc(c, 'ORIGINAL_VERIFIED')}
                          className="px-2 py-1 rounded-sm bg-primary hover:bg-primary-active text-on-primary text-[11px] font-medium inline-flex items-center gap-1 transition-colors"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Duyệt KYC
                        </button>
                      )}
                      {canRestrict && (
                        <button
                          onClick={() => setRestrictTarget(c)}
                          className="px-2 py-1 rounded-sm border border-hairline bg-canvas hover:bg-surface-soft text-[11px] font-medium text-ink inline-flex items-center gap-1 transition-colors"
                        >
                          {c.is_restricted ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                          {c.is_restricted ? 'Mở khóa' : 'Khóa'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmModal
        open={!!restrictTarget}
        variant={restrictTarget?.is_restricted ? 'primary' : 'danger'}
        title={
          restrictTarget?.is_restricted
            ? `Mở khóa quyền thuê xe cho ${restrictTarget.full_name}?`
            : `Tạm khóa quyền thuê xe của ${restrictTarget?.full_name}?`
        }
        description={
          restrictTarget?.is_restricted
            ? 'Khách hàng sẽ được phép đặt xe và nhận bàn giao xe trở lại.'
            : 'Khách hàng sẽ bị chặn đặt xe mới và chặn bàn giao tại quầy cho đến khi được mở khóa.'
        }
        confirmLabel={restrictTarget?.is_restricted ? 'Mở khóa ngay' : 'Xác nhận khóa'}
        onCancel={() => setRestrictTarget(null)}
        onConfirm={async () => {
          if (restrictTarget) await handleToggleRestrict(restrictTarget);
          setRestrictTarget(null);
        }}
      />
    </div>
  );
}
