'use client';

import React, { useEffect, useState } from 'react';
import { Plus, RefreshCw, X } from 'lucide-react';
import {
  fetchVehicleModels,
  createVehicleModel,
  updateVehicleModel,
} from '@/services/fleet.service';
import { StatusBadge } from '@/lib/labels';
import Modal from '@/components/Modal';
import type { VehicleModel, VehicleType } from '@shared/types';

const TYPE_LABELS: Record<VehicleType, string> = {
  SCOOTER: 'Xe tay ga',
  SEMI_AUTOMATIC: 'Xe số',
  MANUAL_CLUTCH: 'Xe côn tay',
  ELECTRIC: 'Xe máy điện',
};

export default function FleetModelsPage() {
  const [models, setModels] = useState<VehicleModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [modelName, setModelName] = useState('');
  const [brand, setBrand] = useState('Honda');
  const [vehicleType, setVehicleType] = useState<VehicleType>('SCOOTER');
  const [displacement, setDisplacement] = useState(125);
  const [dailyPrice, setDailyPrice] = useState(160000);
  const [description, setDescription] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      setModels((await fetchVehicleModels()) || []);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!modelName.trim()) return;
    await createVehicleModel({
      model_name: modelName.trim(),
      brand: brand.trim(),
      vehicle_type: vehicleType,
      displacement: Number(displacement),
      daily_rent_price: Number(dailyPrice),
      description: description.trim() || undefined,
    });
    setModalOpen(false);
    setModelName('');
    setDescription('');
    loadData();
  };

  const handleToggleStatus = async (m: VehicleModel) => {
    await updateVehicleModel(m.model_id, {
      status: m.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE',
    });
    loadData();
  };

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Dòng xe & Bảng giá thuê
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Quản lý phân khúc dòng xe, dung tích động cơ và đơn giá niêm yết theo ngày
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={loadData}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
          <button
            onClick={() => setModalOpen(true)}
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
                <th className="px-4 py-3 text-left whitespace-nowrap">Tên dòng xe</th>
                <th className="px-4 py-3 text-left whitespace-nowrap">Hãng</th>
                <th className="px-4 py-3 text-left whitespace-nowrap">Phân khúc</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Dung tích</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Đơn giá / ngày</th>
                <th className="px-4 py-3 text-center whitespace-nowrap">Trạng thái</th>
                <th className="px-4 py-3 text-right whitespace-nowrap">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline">
              {models.map((m) => (
                <tr key={m.model_id} className="hover:bg-surface-soft/60 transition-colors">
                  <td className="px-4 py-3 text-left text-xs font-medium text-ink">
                    <div>{m.model_name}</div>
                    {m.description && (
                      <div className="text-[11px] text-subtle font-normal truncate max-w-xs mt-0.5">
                        {m.description}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-left text-xs text-body whitespace-nowrap">{m.brand}</td>
                  <td className="px-4 py-3 text-left text-xs whitespace-nowrap">
                    <span className="inline-block px-2 py-0.5 rounded-xs bg-surface-soft border border-hairline text-body font-medium text-[11px]">
                      {TYPE_LABELS[m.vehicle_type]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-right font-mono tabular-nums text-muted whitespace-nowrap">
                    {m.displacement ? `${m.displacement} cc` : 'Điện'}
                  </td>
                  <td className="px-4 py-3 text-xs text-right font-mono tabular-nums font-semibold text-ink whitespace-nowrap">
                    {Number(m.daily_rent_price).toLocaleString('vi-VN')}&nbsp;đ
                  </td>
                  <td className="px-4 py-3 text-xs text-center whitespace-nowrap">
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
                  <td className="px-4 py-3 text-xs text-right whitespace-nowrap">
                    <button
                      onClick={() => handleToggleStatus(m)}
                      className="px-2.5 py-1 rounded-sm border border-hairline hover:bg-surface-soft text-xs font-medium text-ink"
                    >
                      {m.status === 'ACTIVE' ? 'Tạm ẩn' : 'Kích hoạt'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} maxWidthClass="max-w-md">
        <form
          onSubmit={handleCreate}
          className="bg-canvas border border-hairline rounded-lg w-full p-6 space-y-4 shadow-overlay"
        >
            <div className="flex items-center justify-between pb-3 border-b border-hairline">
              <h3 className="text-base font-medium text-ink">Thêm dòng xe mới</h3>
              <button type="button" onClick={() => setModalOpen(false)} className="text-subtle hover:text-ink">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-medium text-muted mb-1">Tên dòng xe *</label>
                <input
                  required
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
                  <input
                    type="number"
                    value={displacement}
                    onChange={(e) => setDisplacement(Number(e.target.value))}
                    className="w-full h-9 px-3 border border-hairline rounded-sm text-ink bg-canvas font-mono"
                  />
                </div>
                <div>
                  <label className="block font-medium text-muted mb-1">Giá thuê/ngày (đ)</label>
                  <input
                    type="number"
                    value={dailyPrice}
                    onChange={(e) => setDailyPrice(Number(e.target.value))}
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
                className="h-9 px-4 rounded-md bg-primary text-on-primary text-xs font-medium"
              >
                Lưu dòng xe
              </button>
            </div>
          </form>
      </Modal>
    </div>
  );
}
