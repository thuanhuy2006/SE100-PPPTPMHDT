'use client';

import React, { useRef, useState } from 'react';
import { Camera, CheckCircle2, X } from 'lucide-react';
import { compressImageToDataUrl } from '@/lib/image-upload';

/**
 * [FE-ADMIN-03] Lưới chụp / tải ảnh hiện trạng 4 góc xe (đầu, trái, phải, đuôi).
 * Ảnh được nén JPEG trên trình duyệt và trả về dạng data URL để gửi kèm checkout/checkin.
 */
export const VEHICLE_PHOTO_ANGLES = [
  { key: 'front', label: 'Mặt trước & Đèn pha', code: 'Góc 1/4' },
  { key: 'left', label: 'Thân xe bên trái', code: 'Góc 2/4' },
  { key: 'right', label: 'Thân xe bên phải & Ống xả', code: 'Góc 3/4' },
  { key: 'rear', label: 'Đuôi xe & Biển số', code: 'Góc 4/4' },
] as const;

export type VehiclePhotoMap = Record<string, string>;

export function countVehiclePhotos(photos: VehiclePhotoMap): number {
  return VEHICLE_PHOTO_ANGLES.filter((a) => !!photos[a.key]).length;
}

export function vehiclePhotoList(photos: VehiclePhotoMap): string[] {
  return VEHICLE_PHOTO_ANGLES.map((a) => photos[a.key]).filter(Boolean);
}

interface Props {
  photos: VehiclePhotoMap;
  onChange: (next: VehiclePhotoMap) => void;
  onError?: (message: string) => void;
}

export default function VehiclePhotoGrid({ photos, onChange, onError }: Props) {
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [busyKeys, setBusyKeys] = useState<string[]>([]);
  // Nhiều ảnh nén cùng lúc: luôn ghép vào bản mới nhất, không thì ảnh xong sau làm mất ảnh xong trước
  const latestPhotos = useRef(photos);
  latestPhotos.current = photos;

  const handleFile = async (key: string, file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onError?.('Vui lòng chọn tệp ảnh (JPG, PNG...).');
      return;
    }
    setBusyKeys((prev) => [...prev, key]);
    try {
      const dataUrl = await compressImageToDataUrl(file);
      latestPhotos.current = { ...latestPhotos.current, [key]: dataUrl };
      onChange(latestPhotos.current);
    } catch {
      onError?.('Không đọc được ảnh, vui lòng chụp lại.');
    } finally {
      setBusyKeys((prev) => prev.filter((k) => k !== key));
      const input = inputRefs.current[key];
      if (input) input.value = '';
    }
  };

  const removePhoto = (key: string) => {
    const next = { ...photos };
    delete next[key];
    onChange(next);
  };

  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
      {VEHICLE_PHOTO_ANGLES.map((angle) => {
        const src = photos[angle.key];
        return (
          <div
            key={angle.key}
            className={`p-2 rounded-sm border text-left ${
              src ? 'border-success-border bg-success-bg/40' : 'border-hairline bg-surface-soft'
            }`}
          >
            <input
              ref={(el) => {
                inputRefs.current[angle.key] = el;
              }}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => handleFile(angle.key, e.target.files?.[0])}
            />
            <div className="relative h-24 mb-2">
              {src ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={src}
                    alt={angle.label}
                    className="h-24 w-full object-cover rounded-xs border border-success-border/70"
                  />
                  <button
                    type="button"
                    onClick={() => removePhoto(angle.key)}
                    className="absolute top-1 right-1 w-5 h-5 rounded-full bg-canvas/90 border border-hairline flex items-center justify-center text-muted hover:text-danger"
                    aria-label={`Xóa ảnh ${angle.label}`}
                  >
                    <X className="w-3 h-3" />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => inputRefs.current[angle.key]?.click()}
                  disabled={busyKeys.includes(angle.key)}
                  className="h-24 w-full rounded-xs border border-dashed border-hairline bg-surface-strong/60 text-subtle hover:text-ink flex flex-col items-center justify-center gap-1.5 px-2 text-center"
                >
                  <Camera className="w-5 h-5" />
                  <span className="text-[10px] font-medium leading-tight">
                    {busyKeys.includes(angle.key) ? 'Đang xử lý ảnh...' : `Chụp / tải ảnh · ${angle.code}`}
                  </span>
                </button>
              )}
            </div>
            <div className="text-[11px] font-medium text-ink flex items-center justify-between gap-1">
              <span className="truncate">{angle.label}</span>
              {src ? (
                <button
                  type="button"
                  onClick={() => inputRefs.current[angle.key]?.click()}
                  className="text-[10px] text-info hover:underline shrink-0 inline-flex items-center gap-0.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-success" />
                  Chụp lại
                </button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
