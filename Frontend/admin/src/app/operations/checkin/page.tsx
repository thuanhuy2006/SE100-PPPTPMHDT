'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Search,
  ClipboardCheck,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  AlertTriangle,
  Receipt,
} from 'lucide-react';
import {
  fetchRentalAgreements,
  fetchRentalAgreementById,
} from '@/services/rental.service';
import { checkinRentalAgreement } from '@/services/operation.service';
import type { RentalAgreement } from '@shared/types';

export default function CheckinWizardPage() {
  const [step, setStep] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [agreement, setAgreement] = useState<RentalAgreement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Return inspection data
  const [checkinOdo, setCheckinOdo] = useState<number>(1450);
  const [hasDamage, setHasDamage] = useState<boolean>(false);
  const [damagePenalty, setDamagePenalty] = useState<number>(0);
  const [penaltyReason, setPenaltyReason] = useState<string>('');
  const [missingHelmets, setMissingHelmets] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    setSearching(true);
    setErrorMsg(null);
    setAgreement(null);

    try {
      const all = await fetchRentalAgreements();
      // Match agreement with status CHECKED_OUT or matching plate/phone
      const match = all.find(
        (a) =>
          a.status === 'CHECKED_OUT' &&
          (a.agreement_id.toLowerCase().includes(searchQuery.toLowerCase()) ||
            a.customer?.phone?.includes(searchQuery.trim()) ||
            a.items?.[0]?.vehicle?.license_plate?.toLowerCase().includes(searchQuery.toLowerCase())),
      );

      if (!match) {
        // Fallback: look for any agreement matching query
        const anyMatch = all.find(
          (a) =>
            a.agreement_id.toLowerCase().includes(searchQuery.toLowerCase()) ||
            a.customer?.phone?.includes(searchQuery.trim()),
        );

        if (anyMatch) {
          setAgreement(anyMatch);
          setStep(2);
        } else {
          setErrorMsg('Không tìm thấy hợp đồng đang thuê xe phù hợp với thông tin tra cứu.');
        }
      } else {
        setAgreement(match);
        setStep(2);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Lỗi tra cứu đơn trả xe.');
    } finally {
      setSearching(false);
    }
  };

  const handleCheckinSubmit = async () => {
    if (!agreement) return;

    const firstItem = agreement.items?.[0];
    if (!firstItem) {
      alert('Không tìm thấy chi tiết xe thuê.');
      return;
    }

    setSubmitting(true);
    try {
      await checkinRentalAgreement({
        agreement_id: agreement.agreement_id,
        items: [
          {
            item_id: firstItem.item_id,
            checkin_odometer: Number(checkinOdo),
            checkin_condition: hasDamage ? `Phát sinh hư hại: ${penaltyReason}` : 'Ngoại quan bình thường',
            damage_penalty: hasDamage ? Number(damagePenalty) : 0,
            penalty_reason: hasDamage ? penaltyReason : undefined,
          },
        ],
      });

      setStep(4);
    } catch (err: any) {
      alert(err.message || 'Lỗi quyết toán trả xe.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 font-sans">
      <div>
        <h1 className="text-2xl font-medium text-ink tracking-tight">
          Tiếp nhận trả xe & Giám định (Check-in)
        </h1>
        <p className="text-sm text-muted mt-0.5">
          Dữ liệu trực tiếp: kiểm tra số km ODO, trễ hạn, phụ kiện và tình trạng hư hại trước khi quyết toán
        </p>
      </div>

      {/* Stepper Header */}
      <div className="grid grid-cols-4 gap-2 text-center text-xs font-medium">
        <div className={`p-2.5 rounded-sm border ${step === 1 ? 'bg-primary text-on-primary border-primary' : step > 1 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          1. Tìm đơn xe trả
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 2 ? 'bg-primary text-on-primary border-primary' : step > 2 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          2. Số km ODO
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 3 ? 'bg-primary text-on-primary border-primary' : step > 3 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          3. Giám định & Phụ phí
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 4 ? 'bg-success text-on-primary border-success' : 'bg-canvas text-muted border-hairline'}`}>
          4. Quyết toán & Đóng đơn
        </div>
      </div>

      {/* Step 1 */}
      {step === 1 && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-medium text-ink">
              Bước 1: Tra cứu hợp đồng đang cho thuê (`CHECKED_OUT`)
            </h2>
            <p className="text-xs text-muted">
              Nhập biển số xe (VD: 59-B1...), số điện thoại hoặc mã đơn để bắt đầu thủ tục nhận xe
            </p>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nhập biển số xe hoặc SĐT khách trả..."
                className="w-full h-11 px-4 text-sm bg-surface-soft border border-hairline rounded-sm text-ink placeholder:text-subtle focus:bg-canvas focus:border-info-border"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !searchQuery.trim()}
              className="h-11 px-6 bg-primary hover:bg-primary-active text-on-primary rounded-sm text-sm font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {searching ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Tìm kiếm</span>
            </button>
          </form>

          {errorMsg && (
            <div className="p-3 bg-danger-bg border border-danger-border text-danger text-xs rounded-sm flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}
        </div>
      )}

      {/* Step 2 */}
      {step === 2 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <div className="flex justify-between items-start pb-4 border-b border-hairline">
            <div>
              <span className="text-xs text-muted">Hợp đồng đối chiếu:</span>
              <h2 className="text-lg font-medium text-ink font-mono">
                #{agreement.agreement_id.slice(0, 8).toUpperCase()}
              </h2>
              <p className="text-xs text-subtle">
                Khách: <strong>{agreement.customer?.full_name || 'Khách thuê'}</strong> &middot; Xe: {agreement.items?.[0]?.vehicle?.license_plate || 'Xe tại trạm'}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-sm text-xs font-medium bg-info-bg text-info border border-info-border">
              {agreement.status}
            </span>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted">
              Số Odometer khi trả (km) <span className="text-danger">*</span>
            </label>
            <input
              type="number"
              value={checkinOdo}
              onChange={(e) => setCheckinOdo(Number(e.target.value))}
              className="w-full h-10 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono tabular-nums text-sm focus:border-info-border"
            />
            <p className="text-[11px] text-subtle">
              Hệ thống sẽ đối chiếu với ODO lúc nhận để ghi nhận quãng đường di chuyển và lịch bảo dưỡng tiếp theo.
            </p>
          </div>

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              onClick={() => setStep(1)}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              &larr; Tìm đơn khác
            </button>
            <button
              onClick={() => setStep(3)}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium"
            >
              Tiếp tục: Giám định hư hại &rarr;
            </button>
          </div>
        </div>
      )}

      {/* Step 3 */}
      {step === 3 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <h2 className="text-base font-medium text-ink">
            Bước 3: Giám định ngoại quan & Phụ thu tổn thất (nếu có)
          </h2>

          <div className="space-y-4">
            <label className="flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={hasDamage}
                onChange={(e) => setHasDamage(e.target.checked)}
                className="w-4 h-4 text-danger rounded-xs"
              />
              <span className="text-xs font-medium text-ink">
                Xe có phát sinh va quẹt, trầy xước hoặc hư hại thân vỏ mới
              </span>
            </label>

            {hasDamage && (
              <div className="p-4 bg-danger-bg/50 border border-danger-border rounded-sm space-y-3">
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-danger">
                    Số tiền đền bù theo báo giá Garage (VNĐ) <span className="text-danger">*</span>
                  </label>
                  <input
                    type="number"
                    value={damagePenalty}
                    onChange={(e) => setDamagePenalty(Number(e.target.value))}
                    className="w-full h-9 px-3 border border-hairline rounded-xs text-xs font-mono tabular-nums text-ink bg-canvas"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block text-xs font-medium text-danger">
                    Chi tiết hư hại & lý do:
                  </label>
                  <input
                    type="text"
                    value={penaltyReason}
                    onChange={(e) => setPenaltyReason(e.target.value)}
                    placeholder="VD: Trầy xước sâu ốp pô, vỡ gương chiếu hậu bên phải..."
                    className="w-full h-9 px-3 border border-hairline rounded-xs text-xs text-ink bg-canvas"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-between pt-4 border-t border-hairline">
            <button
              onClick={() => setStep(2)}
              className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft"
            >
              &larr; Quay lại
            </button>
            <button
              disabled={submitting}
              onClick={handleCheckinSubmit}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium flex items-center gap-2"
            >
              {submitting ? 'Đang quyết toán...' : 'Xác nhận thu hồi xe & Quyết toán'}
            </button>
          </div>
        </div>
      )}

      {/* Step 4 */}
      {step === 4 && (
        <div className="bg-canvas p-10 rounded-md border border-hairline shadow-subtle text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-success-bg text-success border border-success-border flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-medium text-ink">
            Tiếp nhận trả xe hoàn tất!
          </h2>
          <p className="text-xs text-muted max-w-md mx-auto">
            Hợp đồng đã chuyển sang trạng thái <strong>COMPLETED (Đã tất toán)</strong>. Xe vật lý đã tự động chuyển sang trạng thái <strong>CLEANING (Chờ rửa)</strong> tại trạm trả.
          </p>
          <div className="pt-4 flex justify-center gap-3">
            <Link
              href="/rentals"
              className="h-10 px-4 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-xs font-medium inline-flex items-center"
            >
              Quay về danh sách hợp đồng
            </Link>
            <button
              onClick={() => {
                setStep(1);
                setAgreement(null);
                setSearchQuery('');
              }}
              className="h-10 px-4 rounded-md bg-primary text-on-primary hover:bg-primary-active text-xs font-medium inline-flex items-center"
            >
              Tiếp tục nhận xe khác
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
