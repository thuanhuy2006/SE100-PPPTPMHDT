'use client';

import React, { useRef } from 'react';
import { Camera, X } from 'lucide-react';
import VehiclePhotoGrid, {
  VEHICLE_PHOTO_ANGLES,
  countVehiclePhotos,
  type VehiclePhotoMap,
} from '@/components/VehiclePhotoGrid';
import NumberInput from '@/components/NumberInput';
import { compressImageToDataUrl } from '@/lib/image-upload';
import type {
  ReturnableAgreement,
  ReturnChargeInput,
  ReturnItemQuote,
  SurchargePolicy,
} from '@shared/types';

export type ReturnableItem = ReturnableAgreement['items'][number];

/** Những gì nhân viên ghi nhận cho một xe. Ảnh là data URL, chỉ tải lên khi xác nhận nhận xe. */
export interface ReturnDraft {
  odometer?: number;
  photos: VehiclePhotoMap;
  quantities: Record<string, number>;
  note: string;
  heavyDamage: boolean;
  damageDescription: string;
  damagePhotos: string[];
}

export const EMPTY_DRAFT: ReturnDraft = {
  photos: {},
  quantities: {},
  note: '',
  heavyDamage: false,
  damageDescription: '',
  damagePhotos: [],
};

/** Chỉ gửi mã và số lượng; mục không còn trong biểu phí của trạm nhận thì bỏ qua. */
export function chargesOf(draft: ReturnDraft, policies: SurchargePolicy[]): ReturnChargeInput[] {
  return policies
    .filter((p) => (draft.quantities[p.policy_code] || 0) > 0)
    .map((p) => ({ policy_code: p.policy_code, quantity: draft.quantities[p.policy_code] }));
}

/** Lý do chưa nhận được xe này, hoặc null khi đã ghi đủ. */
export function missingInDraft(draft: ReturnDraft): string | null {
  if (countVehiclePhotos(draft.photos) < VEHICLE_PHOTO_ANGLES.length) {
    return `chưa đủ ${VEHICLE_PHOTO_ANGLES.length} ảnh`;
  }
  if (draft.heavyDamage && (!draft.damageDescription.trim() || draft.damagePhotos.length === 0)) {
    return 'hư hỏng nặng cần mô tả và ít nhất 1 ảnh';
  }
  return null;
}

const formatVnd = (amount: number) => `${Number(amount).toLocaleString('vi-VN')} đ`;

const rateLabel = (p: SurchargePolicy) =>
  p.charge_type === 'PERCENT_DAILY_PRICE' ? `${Number(p.amount)}% giá ngày` : formatVnd(p.amount);

interface Props {
  item: ReturnableItem;
  draft: ReturnDraft;
  policies: SurchargePolicy[];
  quote?: ReturnItemQuote;
  onChange: (patch: Partial<ReturnDraft>) => void;
  onError: (message: string) => void;
}

export default function ReturnItemForm({
  item,
  draft,
  policies,
  quote,
  onChange,
  onError,
}: Props) {
  const damageInputRef = useRef<HTMLInputElement | null>(null);
  const plate = item.license_plate || 'chưa có biển số';
  const handedOver = item.accessories.filter((a) => a.quantity > 0);

  const setQuantity = (code: string, quantity: number) =>
    onChange({
      quantities: { ...draft.quantities, [code]: Math.max(0, Math.floor(quantity) || 0) },
    });

  const addDamagePhotos = async (files: FileList | null) => {
    try {
      const added = await Promise.all(Array.from(files || []).map((f) => compressImageToDataUrl(f)));
      onChange({ damagePhotos: [...draft.damagePhotos, ...added] });
    } catch (err: any) {
      onError(err.message || 'Không đọc được ảnh, vui lòng chụp lại.');
    } finally {
      if (damageInputRef.current) damageInputRef.current.value = '';
    }
  };

  const quantityFields = (category: SurchargePolicy['category']) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
      {policies
        .filter((p) => p.category === category)
        .map((p) => (
          <label
            key={p.policy_code}
            className="flex items-center justify-between gap-3 p-2.5 bg-canvas border border-hairline rounded-sm text-xs"
          >
            <span className="min-w-0">
              <span className="block text-ink">{p.policy_name}</span>
              <span className="block text-subtle tabular-nums">{rateLabel(p)}</span>
            </span>
            <NumberInput
              min={0}
              value={draft.quantities[p.policy_code] || 0}
              onChange={(v) => setQuantity(p.policy_code, v ?? 0)}
              aria-label={`Số lượng: ${p.policy_name}, xe ${plate}`}
              className="w-16 h-8 px-2 shrink-0 border border-hairline rounded-xs text-right font-mono tabular-nums text-ink bg-canvas"
            />
          </label>
        ))}
    </div>
  );

  const has = (category: SurchargePolicy['category']) =>
    policies.some((p) => p.category === category);

  return (
    <section className="p-4 bg-surface-soft/50 border border-hairline rounded-sm space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-ink">{item.model_name || 'Xe máy'}</h3>
        <span className="font-mono text-xs font-semibold text-ink px-2 py-0.5 rounded-xs bg-canvas border border-border-strong">
          {plate}
        </span>
      </div>

      <div className="space-y-2">
        <h4 className="text-xs font-medium text-muted">
          Ảnh hiện trạng ({countVehiclePhotos(draft.photos)}/{VEHICLE_PHOTO_ANGLES.length} góc)
        </h4>
        <VehiclePhotoGrid
          photos={draft.photos}
          onChange={(photos) => onChange({ photos })}
          onError={onError}
        />
      </div>

      {has('ACCESSORY') && (
        <div className="space-y-2">
          <h4 className="text-xs font-medium text-muted">Phụ kiện thiếu</h4>
          <p className="text-xs text-subtle">
            Đã giao:{' '}
            {handedOver.length > 0
              ? handedOver.map((a) => `${a.name} x${a.quantity}`).join(', ')
              : 'không có phụ kiện'}
          </p>
          {quantityFields('ACCESSORY')}
        </div>
      )}

      {has('CLEANING') && (
        <div className="space-y-2">
          <h4 className="text-xs font-medium text-muted">Vệ sinh</h4>
          {policies
            .filter((p) => p.category === 'CLEANING')
            .map((p) => (
              <label key={p.policy_code} className="flex items-center gap-2 text-xs text-ink">
                <input
                  type="checkbox"
                  checked={(draft.quantities[p.policy_code] || 0) > 0}
                  onChange={(e) => setQuantity(p.policy_code, e.target.checked ? 1 : 0)}
                  className="w-4 h-4 rounded-xs"
                />
                {p.policy_name}
                <span className="text-subtle tabular-nums">{rateLabel(p)}</span>
              </label>
            ))}
        </div>
      )}

      {has('DAMAGE') && (
        <div className="space-y-2">
          <h4 className="text-xs font-medium text-muted">Hư hỏng nhẹ, mất chìa khóa hoặc giấy tờ xe</h4>
          {quantityFields('DAMAGE')}
        </div>
      )}

      <div className="space-y-2">
        <label className="flex items-center gap-2 text-xs font-medium text-ink">
          <input
            type="checkbox"
            checked={draft.heavyDamage}
            onChange={(e) => onChange({ heavyDamage: e.target.checked })}
            className="w-4 h-4 rounded-xs"
          />
          Hư hỏng nặng, cần báo giá của gara
        </label>
        {draft.heavyDamage && (
          <div className="p-3 bg-warning-bg/50 border border-warning-border rounded-sm space-y-3 text-xs">
            <p className="text-ink">
              Quản lý sẽ nhập giá sau khi có báo giá của gara. Khách không phải trả ngay.
            </p>
            <label className="block space-y-1">
              <span className="block font-medium text-muted">Mô tả hư hỏng *</span>
              <textarea
                rows={2}
                value={draft.damageDescription}
                onChange={(e) => onChange({ damageDescription: e.target.value })}
                placeholder="VD: Gãy chảng ba, móp bình xăng bên phải"
                className="w-full p-2 border border-hairline rounded-xs text-ink bg-canvas"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              {draft.damagePhotos.map((src, idx) => (
                <div key={idx} className="relative">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={src}
                    alt={`Ảnh hư hỏng ${idx + 1}`}
                    className="h-20 w-20 object-cover rounded-xs border border-hairline"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onChange({ damagePhotos: draft.damagePhotos.filter((_, i) => i !== idx) })
                    }
                    aria-label={`Xóa ảnh hư hỏng ${idx + 1}`}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-canvas/90 border border-hairline flex items-center justify-center text-muted hover:text-danger"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => damageInputRef.current?.click()}
                className="h-20 w-20 rounded-xs border border-dashed border-hairline bg-canvas text-subtle hover:text-ink flex flex-col items-center justify-center gap-1"
              >
                <Camera className="w-4 h-4" />
                Thêm ảnh
              </button>
              <input
                ref={damageInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => addDamagePhotos(e.target.files)}
              />
            </div>
          </div>
        )}
      </div>

      <label className="block space-y-1 text-xs">
        <span className="block font-medium text-muted">Ghi chú tình trạng xe</span>
        <input
          type="text"
          value={draft.note}
          onChange={(e) => onChange({ note: e.target.value })}
          placeholder="Không bắt buộc"
          className="w-full h-9 px-3 border border-hairline rounded-xs text-ink bg-canvas"
        />
      </label>

      {quote && quote.total > 0 && (
        <dl className="pt-3 border-t border-hairline space-y-1 text-xs">
          {quote.late_fee > 0 && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">Trả trễ</dt>
              <dd className="font-mono tabular-nums text-ink">{formatVnd(quote.late_fee)}</dd>
            </div>
          )}
          {quote.lines.map((l) => (
            <div key={l.policy_code} className="flex justify-between gap-3">
              <dt className="text-muted">
                {l.policy_name}
                {l.quantity > 1 ? ` x${l.quantity}` : ''}
              </dt>
              <dd className="font-mono tabular-nums text-ink">{formatVnd(l.amount)}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-3 font-medium text-ink">
            <dt>Phụ thu của xe này</dt>
            <dd className="font-mono tabular-nums">{formatVnd(quote.total)}</dd>
          </div>
        </dl>
      )}
    </section>
  );
}
