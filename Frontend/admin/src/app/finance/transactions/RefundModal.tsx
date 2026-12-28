'use client';

import React, { useState } from 'react';
import { X } from 'lucide-react';
import Modal from '@/components/Modal';
import { useToast } from '@/components/ToastProvider';
import { confirmRefund, refundViaVnPay } from '@/services/finance.service';
import type { PaymentTransaction } from '@shared/types';

/** VNPAY_SEND: gọi API hoàn tiền. VNPAY_DONE: đã thấy hoàn xong trên trang quản trị VNPAY, xác nhận tay. */
type RefundWay = 'VNPAY_SEND' | 'VNPAY_DONE' | 'CASH' | 'BANK_TRANSFER';

const WAY_LABELS: Record<RefundWay, string> = {
  VNPAY_SEND: 'Hoàn qua VNPAY',
  VNPAY_DONE: 'VNPAY đã hoàn xong, xác nhận tay',
  CASH: 'Trả tiền mặt tại quầy',
  BANK_TRANSFER: 'Chuyển khoản tại quầy',
};

interface RefundModalProps {
  refund: PaymentTransaction;
  onClose: () => void;
  onDone: () => Promise<void>;
}

/** [NV-03] Hoàn một khoản đang chờ: gửi lệnh sang VNPAY, hoặc xác nhận đã trả lại tiền cho khách. */
export default function RefundModal({ refund, onClose, onDone }: RefundModalProps) {
  const toast = useToast();
  const paidByVnPay = refund.payment_method === 'VNPAY';
  const alreadySent = !!refund.refund_requested_at;
  const canSend = paidByVnPay && !alreadySent && !!refund.refund_source_transaction_id;
  const ways: RefundWay[] = [
    ...(canSend ? (['VNPAY_SEND'] as const) : []),
    ...(paidByVnPay && alreadySent ? (['VNPAY_DONE'] as const) : []),
    'CASH',
    'BANK_TRANSFER',
  ];

  // Lệnh đã gửi mà chưa rõ kết quả thì để người dùng tự chọn, tránh trả hai lần
  const [way, setWay] = useState<RefundWay | null>(alreadySent ? null : ways[0]);
  const [reference, setReference] = useState('');
  const [vnPayChecked, setVnPayChecked] = useState(false);
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const needsReference = way === 'BANK_TRANSFER' || way === 'VNPAY_DONE';
  const atCounter = way === 'CASH' || way === 'BANK_TRANSFER';
  const needsVnPayCheck = alreadySent && atCounter;
  const amount = `${Number(refund.amount).toLocaleString('vi-VN')} đ`;

  const sendToVnPay = async () => {
    const result = await refundViaVnPay(refund.transaction_id);
    if (result.status === 'SUCCESS') {
      toast.success(`VNPAY đã nhận lệnh hoàn ${amount}`);
    } else if (result.refund_requested_at) {
      toast.warning('Chưa rõ VNPAY đã hoàn xong chưa', result.provider_message || undefined);
    } else {
      toast.error('Chưa hoàn được tiền', result.provider_message || undefined);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!way) return;
    setSaving(true);
    try {
      if (way === 'VNPAY_SEND') {
        await sendToVnPay();
      } else {
        await confirmRefund(refund.transaction_id, {
          payment_method: way === 'VNPAY_DONE' ? undefined : way,
          provider_transaction_id: needsReference ? reference.trim() : undefined,
          vnpay_checked: needsVnPayCheck ? vnPayChecked : undefined,
          note: note.trim() || undefined,
        });
        toast.success(`Đã xác nhận hoàn ${amount}`);
      }
      onClose();
    } catch (err: any) {
      toast.error('Chưa hoàn được tiền', err?.message);
    } finally {
      setSaving(false);
      // Lỗi cũng tải lại: người khác có thể vừa hoàn khoản này
      await onDone();
    }
  };

  return (
    <Modal open onClose={onClose} closeDisabled={saving} maxWidthClass="max-w-md">
      <form
        onSubmit={handleSubmit}
        className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay text-xs"
      >
        <div className="flex items-center justify-between pb-3 border-b border-hairline">
          <h3 className="text-base font-medium text-ink">Hoàn tiền cho khách</h3>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
            className="text-subtle hover:text-ink"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="rounded-sm bg-surface-soft border border-hairline p-3 space-y-1">
          <div className="text-lg font-semibold font-mono text-ink tabular-nums">{amount}</div>
          <div className="text-muted">
            {refund.agreement_id ? `Hợp đồng #${refund.agreement_id.slice(0, 8).toUpperCase()} · ` : ''}
            {paidByVnPay ? 'Khách đã trả qua VNPAY' : 'Khách đã trả tại quầy'}
          </div>
        </div>

        {refund.provider_message && (
          <p className="rounded-sm border border-warning-border bg-warning-bg text-warning px-3 py-2">
            {refund.provider_message}
          </p>
        )}

        <fieldset className="space-y-2">
          <legend className="font-medium text-muted mb-1">Cách hoàn</legend>
          {ways.map((option) => (
            <label key={option} className="flex items-center gap-2 text-sm text-ink cursor-pointer">
              <input
                type="radio"
                name="refund-way"
                checked={way === option}
                onChange={() => {
                  setWay(option);
                  setVnPayChecked(false);
                }}
                disabled={saving}
              />
              {WAY_LABELS[option]}
            </label>
          ))}
        </fieldset>

        {needsVnPayCheck && (
          <div role="alert" className="rounded-sm border border-danger-border bg-danger-bg text-danger px-3 py-2 space-y-2">
            <p>
              Lệnh hoàn đã được gửi sang VNPAY. Chỉ trả tại quầy khi trang quản trị VNPAY cho thấy khoản này chưa
              được hoàn, nếu không khách sẽ nhận tiền hai lần.
            </p>
            <label className="flex items-start gap-2 text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={vnPayChecked}
                onChange={(e) => setVnPayChecked(e.target.checked)}
                disabled={saving}
                className="mt-0.5"
              />
              <span>Tôi đã kiểm tra trên trang quản trị VNPAY và xác nhận khoản này chưa được hoàn ở đó.</span>
            </label>
          </div>
        )}

        {needsReference && (
          <label className="block font-medium text-muted">
            {way === 'VNPAY_DONE' ? 'Mã giao dịch hoàn trên trang VNPAY *' : 'Mã giao dịch ngân hàng *'}
            <input
              type="text"
              required
              maxLength={140}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              className="mt-1 w-full h-9 px-2.5 border border-hairline rounded-sm text-ink bg-canvas font-mono"
            />
          </label>
        )}

        {way && way !== 'VNPAY_SEND' && (
          <label className="block font-medium text-muted">
            Ghi chú
            <input
              type="text"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="mt-1 w-full h-9 px-2.5 border border-hairline rounded-sm text-ink bg-canvas font-normal"
            />
          </label>
        )}

        <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-9 px-4 rounded-md border border-hairline font-medium text-ink"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving || !way || (needsReference && !reference.trim()) || (needsVnPayCheck && !vnPayChecked)}
            className="h-9 px-4 rounded-md bg-ink text-white font-medium disabled:opacity-60"
          >
            {saving ? 'Đang xử lý...' : way === 'VNPAY_SEND' ? `Gửi lệnh hoàn ${amount}` : `Xác nhận đã trả ${amount}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
