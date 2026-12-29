'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Truck,
  ArrowRight,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  Bike,
} from 'lucide-react';
import Highlight from '@/components/Highlight';
import { createTransferOrder, fetchTransferOrders } from '@/services/transfer.service';
import { fetchBranches, fetchBranchCapacity } from '@/services/branch.service';
import { fetchVehicles } from '@/services/fleet.service';
import { getLockedBranchId } from '@/services/api-client';
import { AlertBanner } from '@/components/AlertBanner';
import {
  NAME_PATTERN,
  NAME_TITLE,
  normalizePhone,
  PHONE_PATTERN,
  PHONE_TITLE,
  phoneChars,
  PLATE_PATTERN,
  PLATE_TITLE,
  plateChars,
} from '@/lib/input-rules';
import type { Branch, BranchCapacityResponse, Vehicle } from '@shared/types';
import { useLiveRefresh } from '@/lib/realtime';

/** Xe sẵn sàng ở trạm đi và chưa nằm trong lệnh điều chuyển nào đang chờ. */
async function fetchMovableVehicles(branchId: string): Promise<Vehicle[]> {
  const [vehicles, orders] = await Promise.all([
    fetchVehicles({ branchId, status: 'AVAILABLE' }),
    fetchTransferOrders(branchId),
  ]);
  const lockedIds = new Set<string>();
  for (const ord of orders || []) {
    if (ord.status === 'PENDING' || ord.status === 'APPROVED') {
      for (const it of ord.items || []) {
        if (it.status !== 'CANCELLED') lockedIds.add(it.vehicle_id);
      }
    }
  }
  return (vehicles || []).filter((v) => !lockedIds.has(v.vehicle_id));
}

export default function CreateTransferPage() {
  const router = useRouter();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);

  // Form states
  const [fromBranchId, setFromBranchId] = useState<string>('');
  const [toBranchId, setToBranchId] = useState<string>('');
  const [availableVehicles, setAvailableVehicles] = useState<Vehicle[]>([]);
  const [selectedVehicleIds, setSelectedVehicleIds] = useState<string[]>([]);
  const [targetCapacity, setTargetCapacity] = useState<BranchCapacityResponse | null>(null);
  const [vehiclesError, setVehiclesError] = useState<string | null>(null);
  const [capacityError, setCapacityError] = useState<string | null>(null);
  const [capacityAttempt, setCapacityAttempt] = useState(0);

  const [truckPlate, setTruckPlate] = useState('');
  const [driverName, setDriverName] = useState('');
  const [driverPhone, setDriverPhone] = useState('');
  const [note, setNote] = useState('Điều chuyển cân bằng đội xe theo nhu cầu trạm.');

  const [submitting, setSubmitting] = useState(false);
  const currentRoute = useRef('');
  currentRoute.current = `${fromBranchId}>${toBranchId}`;
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    fetchBranches()
      .then((list) => {
        setBranches(list || []);
        if (list && list.length >= 2) {
          // [FE-ADMIN-11] Quản lý, nhân viên: trạm đi mặc định là chi nhánh của mình
          const lockedId = getLockedBranchId();
          const from = list.find((b) => b.branch_id === lockedId) || list[0];
          setFromBranchId(from.branch_id);
          setToBranchId(list.find((b) => b !== from)!.branch_id);
        }
      })
      .catch((err: any) => setErrorMsg(`Không tải được danh sách chi nhánh. ${err.message}`))
      .finally(() => setLoading(false));
  }, []);

  // When source branch changes, fetch available vehicles not already locked in another PENDING/APPROVED transfer
  useEffect(() => {
    if (!fromBranchId) return;
    fetchMovableVehicles(fromBranchId)
      .then((list) => {
        setAvailableVehicles(list);
        setSelectedVehicleIds([]);
        setVehiclesError(null);
      })
      .catch((err: any) => {
        setAvailableVehicles([]);
        setSelectedVehicleIds([]);
        setVehiclesError(err.message || 'Lỗi không xác định');
      });
  }, [fromBranchId]);

  // Xe hoặc sức chứa vừa đổi ở nơi khác: cập nhật danh sách, chỉ bỏ chọn những xe không còn chuyển được
  useLiveRefresh(
    ['vehicles', 'transfers', 'rentals'],
    async () => {
      const [list, capacity] = await Promise.all([
        fetchMovableVehicles(fromBranchId),
        fetchBranchCapacity(toBranchId),
      ]);
      if (currentRoute.current !== `${fromBranchId}>${toBranchId}`) return;
      setAvailableVehicles(list);
      setSelectedVehicleIds((prev) => prev.filter((id) => list.some((v) => v.vehicle_id === id)));
      setTargetCapacity(capacity);
    },
    submitting || !fromBranchId || !toBranchId,
  );

  // When target branch changes, check capacity
  useEffect(() => {
    if (!toBranchId) return;
    let stale = false;
    setTargetCapacity(null);
    setCapacityError(null);
    fetchBranchCapacity(toBranchId)
      .then((cap) => !stale && setTargetCapacity(cap))
      .catch((err: any) => !stale && setCapacityError(err.message || 'Lỗi không xác định'));
    return () => {
      stale = true;
    };
  }, [toBranchId, capacityAttempt]);

  // Chọn trạm đi trùng trạm đích thì đổi chỗ hai trạm, để lập được lệnh nhận xe về trạm mình
  const handleFromBranchChange = (id: string) => {
    if (id === toBranchId) setToBranchId(fromBranchId);
    setFromBranchId(id);
  };

  const handleToggleVehicle = (id: string) => {
    setSelectedVehicleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const isOverflow = !!targetCapacity && selectedVehicleIds.length > targetCapacity.remainingSlots;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!fromBranchId || !toBranchId) {
      setErrorMsg('Vui lòng chọn trạm xuất phát và trạm đích.');
      return;
    }

    if (fromBranchId === toBranchId) {
      setErrorMsg('Trạm xuất phát và trạm đích không được trùng nhau.');
      return;
    }

    if (selectedVehicleIds.length === 0) {
      setErrorMsg('Vui lòng chọn ít nhất 1 xe vật lý để chuyển.');
      return;
    }

    if (!targetCapacity) {
      setErrorMsg('Chưa kiểm tra được sức chứa trạm đích nên chưa tạo được lệnh.');
      return;
    }

    if (isOverflow) {
      setErrorMsg('Trạm đích không đủ sức chứa để tiếp nhận số lượng xe này!');
      return;
    }

    setSubmitting(true);
    try {
      await createTransferOrder({
        from_branch_id: fromBranchId,
        to_branch_id: toBranchId,
        vehicle_ids: selectedVehicleIds,
        truck_license_plate: truckPlate.trim() || undefined,
        driver_name: driverName.trim() || undefined,
        driver_phone: normalizePhone(driverPhone) || undefined,
        note,
      });

      router.push('/transfers');
    } catch (err: any) {
      setErrorMsg(err.message || 'Lỗi khi khởi tạo lệnh điều chuyển');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6 font-sans">
      <Link href="/transfers" className="text-xs font-medium text-link hover:text-link-active inline-flex items-center gap-1">
        &larr; Quay lại danh sách điều chuyển
      </Link>

      <div>
        <h1 className="text-2xl font-medium text-ink tracking-tight">
          Khởi tạo lệnh điều chuyển xe
        </h1>
        <p className="text-sm text-muted mt-0.5">
          Tự động kiểm tra sức chứa bãi xe đích theo thời gian thực để ngăn quá tải
        </p>
      </div>

      <form onSubmit={handleSubmit} className="bg-canvas p-6 sm:p-8 rounded-md border border-hairline shadow-subtle space-y-6">
        {errorMsg && (
          <div className="p-3 bg-danger-bg border border-danger-border text-danger text-xs rounded-sm flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Source and Target Branch Select */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted">
              Trạm xuất phát (Nguồn) <span className="text-danger">*</span>
            </label>
            <select
              value={fromBranchId}
              onChange={(e) => handleFromBranchChange(e.target.value)}
              className="w-full h-10 px-3 text-xs bg-canvas border border-hairline rounded-sm text-ink focus:border-info-border"
            >
              {branches.map((b) => (
                <option key={b.branch_id} value={b.branch_id}>
                  {b.branch_name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-muted">
              Trạm tiếp nhận (Đích) <span className="text-danger">*</span>
            </label>
            <select
              value={toBranchId}
              onChange={(e) => setToBranchId(e.target.value)}
              className="w-full h-10 px-3 text-xs bg-canvas border border-hairline rounded-sm text-ink focus:border-info-border"
            >
              {branches.map((b) => (
                <option key={b.branch_id} value={b.branch_id} disabled={b.branch_id === fromBranchId}>
                  {b.branch_name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {capacityError && (
          <AlertBanner
            variant="danger"
            title="Không kiểm tra được sức chứa trạm đích"
            action={
              <button
                type="button"
                onClick={() => setCapacityAttempt((n) => n + 1)}
                className="h-8 px-3 rounded-sm border border-danger-border bg-canvas text-danger text-xs font-medium"
              >
                Thử lại
              </button>
            }
          >
            <div>{capacityError}</div>
            <div>Chưa tạo được lệnh cho đến khi biết số chỗ trống.</div>
          </AlertBanner>
        )}
        {toBranchId && !targetCapacity && !capacityError && (
          <p className="text-xs text-subtle">Đang kiểm tra sức chứa trạm đích...</p>
        )}

        {/* Live Target Capacity Indicator */}
        {targetCapacity && (
          <div
            className={`p-3.5 rounded-sm border text-xs flex items-center justify-between ${
              isOverflow
                ? 'bg-danger-bg text-danger border-danger-border'
                : 'bg-success-bg text-success border-success-border'
            }`}
          >
            <div className="flex items-center gap-2">
              {isOverflow ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>
                <Highlight>
                  {isOverflow
                    ? `Quá tải: Trạm đích chỉ còn ${targetCapacity.remainingSlots} chỗ trống, không thể nhận thêm ${selectedVehicleIds.length} xe!`
                    : `Trạm đích còn trống ${targetCapacity.remainingSlots} chỗ đỗ xe${
                        targetCapacity.incomingCount ? ` (đã trừ ${targetCapacity.incomingCount} xe đang được chuyển tới)` : ''
                      }.`}
                </Highlight>
              </span>
            </div>
            <span className="font-mono tabular-nums font-medium">
              Đang chọn: {selectedVehicleIds.length} xe
            </span>
          </div>
        )}

        {/* Vehicle Selection List from Source Branch */}
        <div className="space-y-2 pt-2 border-t border-hairline">
          <div className="flex justify-between items-center">
            <label className="text-xs font-medium text-muted">
              Chọn danh sách xe sẵn sàng tại trạm xuất phát:
            </label>
            <span className="text-xs text-subtle font-mono">
              Tổng số xe trống: {availableVehicles.length}
            </span>
          </div>

          {vehiclesError ? (
            <AlertBanner variant="danger" title="Không tải được danh sách xe ở trạm xuất phát">
              {vehiclesError}
            </AlertBanner>
          ) : availableVehicles.length === 0 ? (
            <div className="p-6 text-center text-xs text-subtle bg-surface-soft border border-hairline rounded-sm">
              Không có xe nào đang sẵn sàng ở trạm nguồn này.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto p-1 border border-hairline rounded-sm">
              {availableVehicles.map((v) => {
                const isSelected = selectedVehicleIds.includes(v.vehicle_id);
                return (
                  <label
                    key={v.vehicle_id}
                    className={`flex items-center gap-2.5 p-2.5 rounded-sm border cursor-pointer text-xs transition-colors ${
                      isSelected
                        ? 'bg-info-bg border-info-border text-ink'
                        : 'bg-canvas border-hairline text-body hover:bg-surface-soft'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isSelected}
                      onChange={() => handleToggleVehicle(v.vehicle_id)}
                      className="w-4 h-4 text-primary rounded-xs"
                    />
                    <div className="min-w-0 flex-1">
                      <span className="font-mono font-medium block truncate">
                        {v.license_plate}
                      </span>
                      <span className="text-[11px] text-subtle block truncate">
                        {v.model?.model_name || 'Xe máy'} &middot; {Number(v.odometer).toLocaleString('vi-VN')} km
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Transportation Logistics Inputs */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-hairline">
          <div className="space-y-1">
            <label className="block text-xs font-medium text-muted">Biển số xe tải chở:</label>
            <input
              type="text"
              maxLength={30}
              pattern={PLATE_PATTERN}
              title={PLATE_TITLE}
              value={truckPlate}
              onChange={(e) => setTruckPlate(plateChars(e.target.value))}
              className="w-full h-9 px-3 text-xs bg-canvas border border-hairline rounded-sm text-ink font-mono"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-muted">Họ tên tài xế:</label>
            <input
              type="text"
              maxLength={150}
              pattern={NAME_PATTERN}
              title={NAME_TITLE}
              value={driverName}
              onChange={(e) => setDriverName(e.target.value)}
              className="w-full h-9 px-3 text-xs bg-canvas border border-hairline rounded-sm text-ink"
            />
          </div>
          <div className="space-y-1">
            <label className="block text-xs font-medium text-muted">Số điện thoại tài xế:</label>
            <input
              type="tel"
              maxLength={20}
              pattern={PHONE_PATTERN}
              title={PHONE_TITLE}
              value={driverPhone}
              onChange={(e) => setDriverPhone(phoneChars(e.target.value))}
              className="w-full h-9 px-3 text-xs bg-canvas border border-hairline rounded-sm text-ink font-mono"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label className="block text-xs font-medium text-muted">Ghi chú điều chuyển:</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="w-full h-9 px-3 text-xs bg-canvas border border-hairline rounded-sm text-ink"
          />
        </div>

        {/* Submit */}
        <div className="pt-3 border-t border-hairline flex justify-end gap-3">
          <Link
            href="/transfers"
            className="h-10 px-4 rounded-md border border-hairline text-ink text-xs font-medium hover:bg-surface-soft inline-flex items-center"
          >
            Hủy bỏ
          </Link>
          <button
            type="submit"
            disabled={submitting || !targetCapacity || isOverflow || selectedVehicleIds.length === 0}
            className="h-10 px-6 rounded-md bg-primary hover:bg-primary-active text-on-primary text-xs font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 shadow-sm"
          >
            {submitting ? 'Đang tạo lệnh...' : 'Gửi lệnh điều chuyển (Chờ duyệt)'}
          </button>
        </div>
      </form>
    </div>
  );
}
