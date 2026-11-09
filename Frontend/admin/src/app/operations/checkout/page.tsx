'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Search,
  KeyRound,
  CheckCircle2,
  AlertCircle,
  Camera,
  Bike,
  ShieldCheck,
  RefreshCw,
} from 'lucide-react';
import {
  fetchRentalAgreements,
  fetchRentalAgreementById,
} from '@/services/rental.service';
import { checkoutRentalAgreement } from '@/services/operation.service';
import type { RentalAgreement } from '@shared/types';

export default function CheckoutWizardPage() {
  const [step, setStep] = useState(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [agreement, setAgreement] = useState<RentalAgreement | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Form step data
  const [odometer, setOdometer] = useState<number>(1200);
  const [helmetCount, setHelmetCount] = useState<number>(2);
  const [raincoatCount, setRaincoatCount] = useState<number>(1);
  const [hasPhoneHolder, setHasPhoneHolder] = useState<boolean>(true);
  const [conditionNote, setConditionNote] = useState<string>('Ngoại quan sạch sẽ, không xước xát lớn.');
  const [submitting, setSubmitting] = useState(false);
  const [completed, setCompleted] = useState(false);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!searchQuery.trim()) return;

    setSearching(true);
    setErrorMsg(null);
    setAgreement(null);

    try {
      // First try fetching by ID directly
      if (searchQuery.trim().length === 36 || searchQuery.trim().startsWith('ag_')) {
        const ag = await fetchRentalAgreementById(searchQuery.trim());
        if (ag) {
          setAgreement(ag);
          setStep(2);
          return;
        }
      }

      // Otherwise search in list
      const all = await fetchRentalAgreements();
      const match = all.find(
        (a) =>
          a.agreement_id.toLowerCase().includes(searchQuery.toLowerCase()) ||
          a.customer?.phone?.includes(searchQuery.trim()) ||
          a.customer?.full_name?.toLowerCase().includes(searchQuery.toLowerCase()),
      );

      if (!match) {
        setErrorMsg('Không tìm thấy hợp đồng phù hợp. Vui lòng kiểm tra lại mã đơn hoặc số điện thoại.');
      } else {
        setAgreement(match);
        setStep(2);
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Lỗi tra cứu hợp đồng.');
    } finally {
      setSearching(false);
    }
  };

  const handleCheckoutSubmit = async () => {
    if (!agreement) return;

    const firstItem = agreement.items?.[0];
    if (!firstItem) {
      alert('Hợp đồng không có chi tiết xe.');
      return;
    }

    setSubmitting(true);
    try {
      await checkoutRentalAgreement({
        agreement_id: agreement.agreement_id,
        items: [
          {
            item_id: firstItem.item_id,
            checkout_odometer: Number(odometer),
            checkout_condition: conditionNote,
            checkout_photos: [
              'https://images.unsplash.com/photo-1558981403-c5f9899a28bc?w=500',
              'https://images.unsplash.com/photo-1568772585407-9361f9bf3a87?w=500',
            ],
            accessories: [
              { name: 'Mũ bảo hiểm', quantity: Number(helmetCount) },
              { name: 'Áo mưa', quantity: Number(raincoatCount) },
              { name: 'Giá đỡ điện thoại', quantity: hasPhoneHolder ? 1 : 0 },
            ],
          },
        ],
      });

      setCompleted(true);
      setStep(4);
    } catch (err: any) {
      alert(err.message || 'Lỗi xử lý bàn giao xe.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-8 font-sans">
      <div>
        <h1 className="text-2xl font-medium text-ink tracking-tight">
          Quy trình bàn giao xe cho khách (Check-out)
        </h1>
        <p className="text-sm text-muted mt-0.5">
          Dữ liệu trực tiếp: kiểm tra giấy tờ, gán xe vật lý, ghi nhận số ODO và bàn giao phụ kiện
        </p>
      </div>

      {/* Stepper Header */}
      <div className="grid grid-cols-4 gap-2 text-center text-xs font-medium">
        <div className={`p-2.5 rounded-sm border ${step === 1 ? 'bg-primary text-on-primary border-primary' : step > 1 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          1. Tìm hợp đồng
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 2 ? 'bg-primary text-on-primary border-primary' : step > 2 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          2. Gán xe & ODO
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 3 ? 'bg-primary text-on-primary border-primary' : step > 3 ? 'bg-success-bg text-success border-success-border' : 'bg-canvas text-muted border-hairline'}`}>
          3. Ảnh & Phụ kiện
        </div>
        <div className={`p-2.5 rounded-sm border ${step === 4 ? 'bg-success text-on-primary border-success' : 'bg-canvas text-muted border-hairline'}`}>
          4. Hoàn tất bàn giao
        </div>
      </div>

      {/* Step 1: Search */}
      {step === 1 && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-5">
          <div className="space-y-1">
            <h2 className="text-base font-medium text-ink">
              Bước 1: Nhập mã hợp đồng hoặc Số điện thoại khách hàng
            </h2>
            <p className="text-xs text-muted">
              Hệ thống sẽ tra cứu trực tiếp từ cơ sở dữ liệu Backend NestJS (Port 5000)
            </p>
          </div>

          <form onSubmit={handleSearch} className="flex gap-2">
            <div className="relative flex-1">
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nhập mã hợp đồng (#AG-...), SĐT hoặc tên khách..."
                className="w-full h-11 px-4 text-sm bg-surface-soft border border-hairline rounded-sm text-ink placeholder:text-subtle focus:bg-canvas focus:border-info-border"
              />
            </div>
            <button
              type="submit"
              disabled={searching || !searchQuery.trim()}
              className="h-11 px-6 bg-primary hover:bg-primary-active text-on-primary rounded-sm text-sm font-medium transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {searching ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Tra cứu</span>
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

      {/* Step 2: Verification & ODO */}
      {step === 2 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <div className="flex justify-between items-start pb-4 border-b border-hairline">
            <div>
              <span className="text-xs text-muted">Hợp đồng tìm thấy:</span>
              <h2 className="text-lg font-medium text-ink font-mono">
                #{agreement.agreement_id.slice(0, 8).toUpperCase()}
              </h2>
              <p className="text-xs text-subtle">
                Khách hàng: <strong>{agreement.customer?.full_name || 'Khách thuê'}</strong> &middot; SĐT: {agreement.customer?.phone || '--'}
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-sm text-xs font-medium bg-success-bg text-success border border-success-border">
              {agreement.status}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-muted">
                Số Odometer khi giao (km) <span className="text-danger">*</span>
              </label>
              <input
                type="number"
                value={odometer}
                onChange={(e) => setOdometer(Number(e.target.value))}
                className="w-full h-10 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono tabular-nums text-sm focus:border-info-border"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-muted">
                Xe được chỉ định bàn giao:
              </label>
              <div className="h-10 px-3 border border-hairline rounded-sm flex items-center font-mono text-xs text-ink bg-surface-soft">
                {agreement.items?.[0]?.vehicle?.license_plate || 'Chưa gán xe'}
              </div>
            </div>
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
              Tiếp tục: Phụ kiện & Ảnh &rarr;
            </button>
          </div>
        </div>
      )}

      {/* Step 3: Photos & Accessories */}
      {step === 3 && agreement && (
        <div className="bg-canvas p-8 rounded-md border border-hairline shadow-subtle space-y-6">
          <h2 className="text-base font-medium text-ink">
            Bước 3: Kiểm kê phụ kiện & Hiện trạng ngoại quan
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1">
              <span className="text-xs font-medium text-ink block">Mũ bảo hiểm nửa đầu</span>
              <input
                type="number"
                value={helmetCount}
                onChange={(e) => setHelmetCount(Number(e.target.value))}
                className="w-full h-8 px-2 border border-hairline rounded-xs text-xs font-mono text-ink bg-canvas"
              />
            </div>
            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1">
              <span className="text-xs font-medium text-ink block">Áo mưa thương hiệu</span>
              <input
                type="number"
                value={raincoatCount}
                onChange={(e) => setRaincoatCount(Number(e.target.value))}
                className="w-full h-8 px-2 border border-hairline rounded-xs text-xs font-mono text-ink bg-canvas"
              />
            </div>
            <div className="p-3 bg-surface-soft border border-hairline rounded-sm space-y-1 flex items-center justify-between">
              <span className="text-xs font-medium text-ink">Giá đỡ điện thoại</span>
              <input
                type="checkbox"
                checked={hasPhoneHolder}
                onChange={(e) => setHasPhoneHolder(e.target.checked)}
                className="w-4 h-4 text-primary rounded-xs"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted">
              Ghi chú hiện trạng thân vỏ xe:
            </label>
            <textarea
              value={conditionNote}
              onChange={(e) => setConditionNote(e.target.value)}
              rows={3}
              className="w-full p-3 text-xs bg-canvas border border-hairline rounded-sm text-ink focus:border-info-border"
            />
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
              onClick={handleCheckoutSubmit}
              className="h-10 px-5 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium flex items-center gap-2"
            >
              {submitting ? 'Đang gửi Backend...' : 'Xác nhận bàn giao & Giao chìa khóa'}
            </button>
          </div>
        </div>
      )}

      {/* Step 4: Completed */}
      {step === 4 && (
        <div className="bg-canvas p-10 rounded-md border border-hairline shadow-subtle text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-success-bg text-success border border-success-border flex items-center justify-center mx-auto">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-medium text-ink">
            Bàn giao xe thành công!
          </h2>
          <p className="text-xs text-muted max-w-md mx-auto">
            Hợp đồng đã chuyển sang trạng thái <strong>CHECKED_OUT (Đang thuê)</strong>. Xe vật lý đã chuyển sang trạng thái <strong>RENTED</strong> trên CSDL Supabase.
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
              Tiếp tục giao xe khác
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
