'use client';

import React, { useEffect, useState } from 'react';
import { Bike, Camera, Plus, RefreshCw, X, Pencil, Trash2, Power } from 'lucide-react';
import {
  fetchVehicleModels,
  createVehicleModel,
  updateVehicleModel,
  deleteVehicleModel,
  uploadModelPhoto,
} from '@/services/fleet.service';
import { compressImageToDataUrl } from '@/lib/image-upload';
import { StatusBadge } from '@/lib/labels';
import Modal from '@/components/Modal';
import ConfirmModal from '@/components/ConfirmModal';
import RowActionMenu from '@/components/RowActionMenu';
import { useToast } from '@/components/ToastProvider';
import NumberInput from '@/components/NumberInput';
import {
  IMAGE_URL_PATTERN,
  IMAGE_URL_TITLE,
  MAX_MONEY,
  NOT_BLANK_PATTERN,
  NOT_BLANK_TITLE,
} from '@/lib/input-rules';
import type { VehicleModel, VehicleType } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

const TYPE_LABELS: Record<VehicleType, string> = {
  SCOOTER: 'Xe tay ga',
  SEMI_AUTOMATIC: 'Xe số',
  MANUAL_CLUTCH: 'Xe côn tay',
  ELECTRIC: 'Xe máy điện',
};

export default function FleetModelsPage() {
  const toast = useToast();
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<VehicleModel | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<VehicleModel | null>(null);

  const [modelName, setModelName] = useState('');
  const [brand, setBrand] = useState('Honda');
  const [vehicleType, setVehicleType] = useState<VehicleType>('SCOOTER');
  const [displacement, setDisplacement] = useState(125);
  const [dailyPrice, setDailyPrice] = useState(160000);
  const [description, setDescription] = useState('');
  const [descriptionEn, setDescriptionEn] = useState('');
  const [thumbnailUrl, setThumbnailUrl] = useState('');
  /** Ảnh vừa chọn từ máy (data URL), chỉ tải lên khi bấm lưu. */
  const [newPhoto, setNewPhoto] = useState('');
  const [photoBusy, setPhotoBusy] = useState(false);

  const loadData = async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      setModels((await fetchVehicleModels(true)) || []);
    } catch (err: any) {
      if (!silent) toast.error('Lỗi tải danh mục dòng xe', err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useLiveRefresh(['models'], () => loadData(true));

  const openCreateModal = () => {
    setEditing(null);
    setModelName('');
    setBrand('Honda');
    setVehicleType('SCOOTER');
    setDisplacement(125);
    setDailyPrice(160000);
    setDescription('');
    setDescriptionEn('');
    setThumbnailUrl('');
    setNewPhoto('');
    setModalOpen(true);
  };

  const openEditModal = (m: VehicleModel) => {
    setEditing(m);
    setModelName(m.model_name);
    setBrand(m.brand);
    setVehicleType(m.vehicle_type);
    setDisplacement(m.displacement || 0);
    setDailyPrice(m.daily_rent_price);
    setDescription(m.description || '');
    setDescriptionEn(m.description_en || '');
    setThumbnailUrl(m.thumbnail_url || '');
    setNewPhoto('');
    setModalOpen(true);
  };

  const handlePickPhoto = async (file?: File) => {
    if (!file) return;
    setPhotoBusy(true);
    try {
      setNewPhoto(await compressImageToDataUrl(file, 1200, 0.85, 'image/webp'));
    } catch (err: any) {
      toast.error('Không dùng được ảnh này', err.message);
    } finally {
      setPhotoBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modelName.trim()) return;
    setSaving(true);
    try {
      let photoUrl = thumbnailUrl.trim();
      if (newPhoto) {
        photoUrl = await uploadModelPhoto(newPhoto);
        // Lưu dòng xe lỗi rồi bấm lại thì không tải ảnh lên lần nữa
        setThumbnailUrl(photoUrl);
        setNewPhoto('');
      }
      const payload = {
        model_name: modelName.trim(),
        brand: brand.trim(),
        vehicle_type: vehicleType,
        displacement: vehicleType === 'ELECTRIC' ? 0 : Number(displacement),
        daily_rent_price: Math.max(10000, Number(dailyPrice)),
        description: description.trim(),
        description_en: descriptionEn.trim(),
        thumbnail_url: photoUrl,
      };
      if (editing) {
        await updateVehicleModel(editing.model_id, payload);
        toast.success('Đã cập nhật dòng xe', modelName.trim());
      } else {
        await createVehicleModel(payload);
        toast.success('Đã thêm dòng xe mới', modelName.trim());
      }
      setModalOpen(false);
      loadData();
    } catch (err: any) {
      toast.error('Không thể lưu dòng xe', err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (m: VehicleModel) => {
    try {
      const next = m.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
      await updateVehicleModel(m.model_id, { status: next });
      toast.success(
        next === 'ACTIVE' ? 'Đã kích hoạt dòng xe' : 'Đã tạm ẩn dòng xe',
        m.model_name,
      );
      loadData();
    } catch (err: any) {
      toast.error('Lỗi cập nhật trạng thái', err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteVehicleModel(deleteTarget.model_id);
      toast.success('Đã xóa dòng xe', deleteTarget.model_name);
      setDeleteTarget(null);
      loadData();
    } catch (err: any) {
      toast.error('Không thể xóa dòng xe', err.message);
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Dòng xe &amp; Bảng giá thuê
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Quản lý phân khúc dòng xe, dung tích động cơ và đơn giá niêm yết theo ngày
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => loadData()}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            onClick={openCreateModal}
            className="h-10 px-4 rounded-md bg-primary hover:bg-primary-active text-on-primary text-sm font-medium inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm dòng xe</span>
          </button>
        </div>
      </div>

      <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
              <tr>
                <th className="px-3 py-3 text-left whitespace-nowrap">Tên dòng xe</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Hãng</th>
                <th className="px-3 py-3 text-left whitespace-nowrap">Phân khúc</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Dung tích</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Đơn giá / ngày</th>
                <th className="px-3 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-3 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {models.map((m) => (
                <tr key={m.model_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-3 py-3 text-left text-xs font-medium text-ink">
                    <div>{m.model_name}</div>
                    {m.description && (
                      <div className="text-[11px] text-subtle font-normal truncate max-w-[220px] mt-0.5">
                        {m.description}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-left text-xs text-body whitespace-nowrap">{m.brand}</td>
                  <td className="px-3 py-3 text-left text-xs whitespace-nowrap">
                    <span className="inline-block px-2 py-0.5 rounded-xs bg-surface-soft border border-hairline text-body font-medium text-[11px]">
                      {TYPE_LABELS[m.vehicle_type]}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs text-right font-mono tabular-nums text-muted whitespace-nowrap">
                    {m.displacement ? `${m.displacement} cc` : 'Điện'}
                  </td>
                  <td className="px-3 py-3 text-xs text-right font-mono tabular-nums font-semibold text-ink whitespace-nowrap">
                    {Number(m.daily_rent_price).toLocaleString('vi-VN')}&nbsp;đ
                  </td>
                  <td className="px-3 py-3 text-xs text-center whitespace-nowrap">
                    <StatusBadge
                      meta={
                        m.status === 'ACTIVE'
                          ? {
                              label: 'Đang kinh doanh',
                              className: 'bg-success-bg text-success border-success-border',
                              dotClass: 'bg-success-border',
                            }
                          : {
                              label: 'Ngừng cho thuê',
                              className: 'bg-slate-100 text-slate-600 border-slate-300',
                              dotClass: 'bg-slate-400',
                            }
                      }
                    />
                  </td>
                  <td className="px-3 py-3 text-xs text-right whitespace-nowrap">
                    <RowActionMenu
                      header={m.model_name}
                      ariaLabel={`Thao tác dòng xe ${m.model_name}`}
                      items={[
                        {
                          key: 'edit',
                          label: 'Sửa thông tin & giá',
                          icon: <Pencil className="w-3.5 h-3.5 shrink-0" />,
                          onClick: () => openEditModal(m),
                        },
                        {
                          key: 'toggle',
                          label: m.status === 'ACTIVE' ? 'Tạm ẩn dòng xe' : 'Kích hoạt lại',
                          icon: <Power className="w-3.5 h-3.5 shrink-0" />,
                          variant: m.status === 'ACTIVE' ? 'warning' : 'success',
                          onClick: () => handleToggleStatus(m),
                        },
                        {
                          key: 'delete',
                          label: 'Xóa dòng xe',
                          icon: <Trash2 className="w-3.5 h-3.5 shrink-0" />,
                          variant: 'danger',
                          dividerBefore: true,
                          onClick: () => setDeleteTarget(m),
                        },
                      ]}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} closeDisabled={saving} maxWidthClass="max-w-md">
        <form
          onSubmit={handleSubmit}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
          <div className="flex items-center justify-between pb-3 border-b border-hairline">
            <h3 className="text-base font-medium text-ink">
              {editing ? 'Chỉnh sửa dòng xe' : 'Thêm dòng xe mới'}
            </h3>
            <button type="button" onClick={() => setModalOpen(false)} className="text-subtle hover:text-ink">
              <X className="w-5 h-5" />
            </button>
          </div>
          <div className="space-y-3 text-xs">
            <div>
              <label className="block font-medium text-muted mb-1">Tên dòng xe *</label>
              <input
                required
                maxLength={150}
                pattern={NOT_BLANK_PATTERN}
                title={NOT_BLANK_TITLE}
                value={modelName}
                onChange={(e) => setModelName(e.target.value)}
                placeholder="VD: Honda SH 160i ABS"
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Hãng xe</label>
                <input
                  required
                  maxLength={100}
                  pattern={NOT_BLANK_PATTERN}
                  title={NOT_BLANK_TITLE}
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Phân khúc</label>
                <select
                  value={vehicleType}
                  onChange={(e) => setVehicleType(e.target.value as VehicleType)}
                  className="w-full h-9 px-2 border border-hairline rounded-sm text-ink bg-canvas"
                >
                  {Object.entries(TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-muted mb-1">Dung tích (cc)</label>
                <NumberInput
                  min={0}
                  disabled={vehicleType === 'ELECTRIC'}
                  value={vehicleType === 'ELECTRIC' ? 0 : displacement}
                  onChange={(v) => setDisplacement(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono disabled:opacity-50"
                />
              </div>
              <div>
                <label className="block font-medium text-muted mb-1">Giá thuê/ngày (đ) *</label>
                <NumberInput
                  min={10000}
                  step={5000}
                  required
                  max={MAX_MONEY}
                  value={dailyPrice}
                  onChange={(v) => setDailyPrice(v ?? 0)}
                  className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block font-medium text-muted mb-1">Mô tả ngắn</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full p-2 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div>
              <label htmlFor="model-description-en" className="block font-medium text-muted mb-1">Mô tả ngắn (tiếng Anh)</label>
              <input
                id="model-description-en"
                value={descriptionEn}
                onChange={(e) => setDescriptionEn(e.target.value)}
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
            <div>
              <span className="block font-medium text-muted mb-1">Ảnh xe</span>
              <div className="flex items-center gap-3">
                <div className="w-28 h-20 shrink-0 rounded-sm border border-hairline bg-surface-soft flex items-center justify-center overflow-hidden">
                  {newPhoto || thumbnailUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={newPhoto || thumbnailUrl} alt="Ảnh xe đang chọn" className="w-full h-full object-contain" />
                  ) : (
                    <Bike className="w-7 h-7 text-subtle" aria-hidden="true" />
                  )}
                </div>
                <div className="space-y-1">
                  <div className="flex items-center gap-3">
                    <label
                      className={`h-9 px-3 rounded-sm border border-dashed border-hairline inline-flex items-center gap-1.5 text-ink cursor-pointer hover:bg-surface-soft focus-within:ring-2 focus-within:ring-primary ${
                        photoBusy || saving ? 'opacity-50 pointer-events-none' : ''
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                      {photoBusy ? 'Đang xử lý ảnh...' : 'Chọn ảnh từ máy'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        disabled={photoBusy || saving}
                        onChange={(e) => {
                          handlePickPhoto(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                    </label>
                    {(newPhoto || thumbnailUrl) && (
                      <button
                        type="button"
                        onClick={() => {
                          setNewPhoto('');
                          setThumbnailUrl('');
                        }}
                        className="text-danger hover:underline"
                      >
                        Bỏ ảnh
                      </button>
                    )}
                  </div>
                  <p className="text-subtle">Ảnh JPG, PNG hoặc WebP. Đẹp nhất là ảnh xe tách nền.</p>
                </div>
              </div>
              <label htmlFor="model-thumbnail" className="block text-muted mt-2 mb-1">Hoặc dán đường dẫn ảnh (https://...)</label>
              <input
                id="model-thumbnail"
                pattern={IMAGE_URL_PATTERN}
                title={IMAGE_URL_TITLE}
                value={newPhoto ? '' : thumbnailUrl}
                onChange={(e) => {
                  setNewPhoto('');
                  setThumbnailUrl(e.target.value);
                }}
                placeholder={newPhoto ? 'Đang dùng ảnh chọn từ máy' : ''}
                className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-hairline">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-9 px-4 rounded-md border border-hairline text-xs font-medium text-ink"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={saving || photoBusy}
              className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium disabled:opacity-60"
            >
              {saving ? 'Đang lưu...' : editing ? 'Lưu thay đổi' : 'Lưu dòng xe'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        variant="danger"
        title={`Xóa dòng xe ${deleteTarget?.model_name}?`}
        description="Dòng xe chỉ có thể xóa khi chưa có xe vật lý nào thuộc dòng này."
        confirmLabel="Xác nhận xóa"
        onCancel={() => setDeleteTarget(null)}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
}
