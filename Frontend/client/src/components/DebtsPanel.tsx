'use client';

import { useEffect, useRef, useState } from 'react';
import type { ReceivableDebt } from '@shared/types';
import { useToast } from '@/components/ToastProvider';
import { startVnPayPayment } from '@/services/api';
import { formatDebtType } from '@/lib/rental-format';
import { useLanguage } from '@/i18n/LanguageContext';

const STATUS_CLS: Record<ReceivableDebt['status'], string> = {
  UNPAID: 'bg-rose-100 text-rose-800',
  PAID: 'bg-emerald-100 text-emerald-800',
  CANCELLED: 'bg-zinc-100 text-zinc-600',
};

const fmtDate = (s?: string | null) => (s ? new Date(s).toLocaleDateString('vi-VN') : '—');

export default function DebtsPanel({
  debts,
  isRestricted,
  onPaid,
}: {
  debts: ReceivableDebt[];
  isRestricted: boolean;
  onPaid: () => void;
}) {
  const toast = useToast();
  const { t } = useLanguage();
  const td = t.account.debts;
  const statusLabel: Record<ReceivableDebt['status'], string> = {
    UNPAID: td.statusUnpaid,
    PAID: td.statusPaid,
    CANCELLED: td.statusCancelled,
  };
  const [payingId, setPayingId] = useState<string | null>(null);
  const sectionRef = useRef<HTMLElement>(null);

  // Quay về từ VNPAY (#debts): trang tải dữ liệu xong mới có bảng này nên trình duyệt không tự cuộn tới.
  useEffect(() => {
    if (window.location.hash === '#debts') sectionRef.current?.scrollIntoView();
  }, []);

  const pay = async (d: ReceivableDebt) => {
    setPayingId(d.debt_id);
    try {
      const res = await startVnPayPayment({
        transaction_type: 'DEBT_PAYMENT',
        debt_id: d.debt_id,
        amount: Number(d.amount),
      });
      if (res.paymentUrl) {
        window.location.href = res.paymentUrl;
        return;
      }
      toast.success(td.paidToast);
      onPaid();
    } catch (e) {
      toast.error(td.payFailed, e instanceof Error ? e.message : undefined);
    } finally {
      setPayingId(null);
    }
  };

  return (
    <section ref={sectionRef} id="debts" className="scroll-mt-24 bg-white border border-[#ebebef] rounded-2xl p-6 space-y-4 shadow-sm">
      <h2 className="text-lg font-bold text-[#141419]">{td.title}</h2>
      {isRestricted && (
        <div role="alert" className="bg-rose-50 border border-rose-200 rounded-xl px-4 py-3 text-sm font-bold text-rose-800">
          {td.restricted}
        </div>
      )}
      {debts.length === 0 ? (
        <p className="text-sm text-[#6a6a74]">{td.empty}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-xs text-[#6a6a74] uppercase">
              <tr>
                <th className="py-2 pr-3">{td.colType}</th>
                <th className="py-2 pr-3">{td.colAgreement}</th>
                <th className="py-2 pr-3">{td.colAmount}</th>
                <th className="py-2 pr-3">{td.colDue}</th>
                <th className="py-2 pr-3">{td.colEvidence}</th>
                <th className="py-2 pr-3">{td.colStatus}</th>
                <th className="py-2" />
              </tr>
            </thead>
            <tbody>
              {debts.map((d) => {
                return (
                  <tr key={d.debt_id} className="border-t border-[#ebebef] align-top">
                    <td className="py-3 pr-3">
                      <div className="font-bold">{formatDebtType(d.debt_type, t)}</div>
                      {d.description && <div className="text-xs text-[#6a6a74]">{d.description}</div>}
                    </td>
                    <td className="py-3 pr-3 font-mono text-xs">{d.agreement_id ? d.agreement_id.slice(0, 8) : '—'}</td>
                    <td className="py-3 pr-3 font-bold whitespace-nowrap">
                      {Number(d.amount).toLocaleString('vi-VN')}đ
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">{fmtDate(d.due_date)}</td>
                    <td className="py-3 pr-3">
                      {d.evidence_url && /^https?:\/\//.test(d.evidence_url) ? (
                        <a href={d.evidence_url} target="_blank" rel="noopener noreferrer" className="text-[#ff8800] font-bold hover:underline">
                          {td.viewPhoto}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-3 pr-3">
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-full whitespace-nowrap ${STATUS_CLS[d.status]}`}>
                        {statusLabel[d.status]}
                      </span>
                    </td>
                    <td className="py-3 text-right">
                      {d.status === 'UNPAID' && (
                        <button
                          type="button"
                          disabled={payingId !== null}
                          onClick={() => pay(d)}
                          className="h-9 px-4 rounded-xl bg-[#ffc709] hover:bg-[#f2ac00] disabled:opacity-60 text-[#141419] font-bold text-xs transition"
                        >
                          {payingId === d.debt_id ? td.processing : td.pay}
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-[#6a6a74]">
        {td.footer}
      </p>
    </section>
  );
}
