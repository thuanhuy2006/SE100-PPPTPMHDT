'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  Navigation,
  RefreshCw,
  AlertTriangle,
  Radio,
  WifiOff,
  ExternalLink,
  Battery,
  ZoomIn,
  ZoomOut,
  Crosshair,
  Globe,
  MapPin,
  Gauge,
  User,
  Phone,
  FileText,
  Send,
} from 'lucide-react';
import type { GpsStatus, RentalAgreement, UserRole } from '@shared/types';
import Highlight from '@/components/Highlight';
import {
  fetchFleetGps,
  sendGpsPing,
  updateGpsStatus,
  type HydratedVehicleGps,
} from '@/services/fleet.service';
import { fetchRentalAgreements } from '@/services/rental.service';
import { getAdminUser } from '@/services/api-client';
import { useToast } from '@/components/ToastProvider';
import { GPS_STATUS_META, VEHICLE_STATUS_META, StatusBadge } from '@/lib/labels';
import { useLiveRefresh } from '@/lib/realtime';

// Web Mercator projection helpers (standard 256px slippy map tiles)
const TILE_SIZE = 256;
const MIN_ZOOM = 7; // Southern & Central Vietnam mainland overview
const MAX_ZOOM = 16; // Street-level Đà Lạt
const PLATE_ZOOM_THRESHOLD = 14; // Show all license plates at Z >= 14
const DALAT_CENTER = { lat: 11.922, lng: 108.455 };
const GEOFENCE_RADIUS_KM = 18;

// Mainland Vietnam bounds (Central Highlands, South Central Coast, Southeast)
// Prevents panning/zooming into offshore disputed waters
const INLAND_BOUNDS = {
  minLat: 10.35,
  maxLat: 13.4,
  minLng: 106.2,
  maxLng: 109.35,
};

// Optional custom tile URL (e.g. Goong Maps / Vietmap) via NEXT_PUBLIC_MAP_TILE_URL
const CUSTOM_TILE_TEMPLATE = process.env.NEXT_PUBLIC_MAP_TILE_URL || '';

function getTileUrl(zoom: number, x: number, y: number) {
  if (CUSTOM_TILE_TEMPLATE) {
    return CUSTOM_TILE_TEMPLATE.replace('{z}', String(zoom))
      .replace('{x}', String(x))
      .replace('{y}', String(y));
  }
  // Default: OpenStreetMap standard tiles (kept inland-clamped)
  return `https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`;
}

function clampCenter(lat: number, lng: number) {
  return {
    lat: Math.max(INLAND_BOUNDS.minLat, Math.min(INLAND_BOUNDS.maxLat, lat)),
    lng: Math.max(INLAND_BOUNDS.minLng, Math.min(INLAND_BOUNDS.maxLng, lng)),
  };
}

function latLngToWorldPx(lat: number, lng: number, zoom: number) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const x = ((lng + 180) / 360) * scale;
  const sinLat = Math.sin((lat * Math.PI) / 180);
  const y =
    (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

function worldPxToLatLng(x: number, y: number, zoom: number) {
  const scale = TILE_SIZE * Math.pow(2, zoom);
  const lng = (x / scale) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / scale;
  const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  return { lat, lng };
}

function metersPerPixel(lat: number, zoom: number) {
  return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
}

function getZoomScopeLabel(zoom: number) {
  if (zoom >= 14) return 'Chi tiết tuyến đường';
  if (zoom >= 12) return 'Khu vực TP. Đà Lạt';
  if (zoom >= 10) return 'Tỉnh Lâm Đồng & lân cận';
  if (zoom >= 8) return 'Tây Nguyên & Nam Trung Bộ';
  return 'Miền Nam & Tây Nguyên';
}

const REGIONAL_MARKERS = [
  { name: 'TP. Đà Lạt', lat: 11.9404, lng: 108.4583, minZoom: 7, maxZoom: 12 },
  { name: 'Chợ Đêm Đà Lạt', lat: 11.9425, lng: 108.4368, minZoom: 12, maxZoom: 16 },
  { name: 'Hồ Tuyền Lâm', lat: 11.897, lng: 108.431, minZoom: 12, maxZoom: 16 },
  { name: 'Đồi chè Cầu Đất', lat: 11.871, lng: 108.532, minZoom: 11, maxZoom: 16 },
  { name: 'Đức Trọng', lat: 11.734, lng: 108.374, minZoom: 8, maxZoom: 12 },
  { name: 'Bảo Lộc', lat: 11.548, lng: 107.807, minZoom: 7, maxZoom: 11 },
  { name: 'Nha Trang', lat: 12.2388, lng: 109.1967, minZoom: 7, maxZoom: 10 },
  { name: 'Phan Thiết', lat: 10.9289, lng: 108.1021, minZoom: 7, maxZoom: 10 },
  { name: 'TP. Hồ Chí Minh', lat: 10.7769, lng: 106.7009, minZoom: 7, maxZoom: 9 },
];

export default function FleetGpsPage() {
  const [items, setItems] = useState<HydratedVehicleGps[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'RENTED' | 'ALERT'>('ALL');
  const [loading, setLoading] = useState(true);
  const toast = useToast();

  // [FE-ADMIN-06] Tu dong cap nhat toa do + hop dong dang thue
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [refreshSeconds, setRefreshSeconds] = useState<15 | 20 | 30>(20);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [rentalByVehicle, setRentalByVehicle] = useState<Record<string, RentalAgreement>>({});
  const [role, setRole] = useState<UserRole>('STAFF');
  const [actionBusy, setActionBusy] = useState(false);
  const isManagerUp = role === 'ADMIN' || role === 'MANAGER';
  const selectedIdRef = useRef<string | null>(null);

  // Interactive map viewport state
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const lastWheelAtRef = useRef<number>(0);
  const [mapSize, setMapSize] = useState({ width: 760, height: 440 });
  const [center, setCenter] = useState(DALAT_CENTER);
  const [zoom, setZoom] = useState(12);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number; centerPxX: number; centerPxY: number } | null>(
    null,
  );

  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      setMapSize({
        width: el.clientWidth || 760,
        height: el.clientHeight || 440,
      });
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Native non-passive wheel listener so mouse-wheel zooming NEVER scrolls the page
  useEffect(() => {
    const el = mapContainerRef.current;
    if (!el) return;

    const handleNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();

      const now = Date.now();
      if (now - lastWheelAtRef.current < 140) return;
      lastWheelAtRef.current = now;

      if (e.deltaY < 0) {
        setZoom((z) => Math.min(MAX_ZOOM, z + 1));
      } else if (e.deltaY > 0) {
        setZoom((z) => Math.max(MIN_ZOOM, z - 1));
      }
    };

    el.addEventListener('wheel', handleNativeWheel, { passive: false });
    return () => {
      el.removeEventListener('wheel', handleNativeWheel);
    };
  }, []);

  useEffect(() => {
    selectedIdRef.current = selectedId;
  }, [selectedId]);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const [list, rentals] = await Promise.all([
        fetchFleetGps(),
        fetchRentalAgreements({ status: 'CHECKED_OUT' }).catch(() => [] as RentalAgreement[]),
      ]);
      setItems(list);
      const map: Record<string, RentalAgreement> = {};
      rentals.forEach((ag) => {
        (ag.items || []).forEach((it) => {
          if (it.vehicle_id) map[it.vehicle_id] = ag;
        });
      });
      setRentalByVehicle(map);
      setLastUpdatedAt(new Date());
      setLoadError(null);
      if (!selectedIdRef.current && list.length > 0) {
        const rented = list.find((g) => g.vehicle?.status === 'RENTED') || list[0];
        setSelectedId(rented.vehicle_id);
      }
    } catch (err: any) {
      if (!silent) setLoadError(err?.message || 'Không tải được dữ liệu GPS');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    setRole((getAdminUser()?.role as UserRole) || 'STAFF');
    loadData();
  }, [loadData]);

  // Vị trí theo nhịp tự làm mới bên dưới; cảnh báo và trạng thái thuê thì cập nhật ngay
  useLiveRefresh(['gps', 'vehicles', 'rentals'], () => loadData(true));

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = setInterval(() => loadData(true), refreshSeconds * 1000);
    return () => clearInterval(timer);
  }, [autoRefresh, refreshSeconds, loadData]);

  const filtered = items.filter((g) => {
    if (statusFilter === 'RENTED') return g.vehicle?.status === 'RENTED';
    if (statusFilter === 'ALERT') return g.gps_status !== 'ONLINE';
    return true;
  });

  const selected = items.find((g) => g.vehicle_id === selectedId) || filtered[0] || null;

  const handleSelectVehicle = (g: HydratedVehicleGps, shouldFocus = true) => {
    setSelectedId(g.vehicle_id);
    if (shouldFocus) {
      setCenter(clampCenter(g.lat, g.lng));
      if (zoom < 13) setZoom(14);
    }
  };

  const handleZoomIn = () => setZoom((z) => Math.min(MAX_ZOOM, z + 1));
  const handleZoomOut = () => setZoom((z) => Math.max(MIN_ZOOM, z - 1));
  const handleResetDaLat = () => {
    setCenter(DALAT_CENTER);
    setZoom(12);
  };
  const handleRegionalView = () => {
    setCenter(clampCenter(11.65, 108.15));
    setZoom(8);
  };
  const handleFocusSelected = () => {
    if (!selected) return;
    setCenter(clampCenter(selected.lat, selected.lng));
    setZoom(14);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const centerPx = latLngToWorldPx(center.lat, center.lng, zoom);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      centerPxX: centerPx.x,
      centerPxY: centerPx.y,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const next = worldPxToLatLng(
      dragStartRef.current.centerPxX - dx,
      dragStartRef.current.centerPxY - dy,
      zoom,
    );
    setCenter(clampCenter(next.lat, next.lng));
  };

  const handlePointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
  };

  // [FE-ADMIN-06] Cap nhat trang thai thiet bi GPS (ADMIN/MANAGER)
  const handleSetGpsStatus = async (vehicleId: string, nextStatus: GpsStatus) => {
    setActionBusy(true);
    try {
      await updateGpsStatus(vehicleId, nextStatus);
      toast.success('Đã cập nhật trạng thái GPS', GPS_STATUS_META[nextStatus]?.label || nextStatus);
      loadData(true);
    } catch (err: any) {
      toast.error('Không thể cập nhật trạng thái GPS', err.message);
    } finally {
      setActionBusy(false);
    }
  };

  // [FE-ADMIN-06] Gui ban tin ping thu nghiem tai vi tri hien tai cua thiet bi
  const handleTestPing = async (g: HydratedVehicleGps) => {
    setActionBusy(true);
    try {
      await sendGpsPing(g.vehicle_id, {
        lat: g.lat,
        lng: g.lng,
        speed_kmh: g.speed_kmh,
        battery_pct: g.battery_percent,
        location_label: g.location_label ?? undefined,
      });
      toast.success('Đã gửi bản tin ping thử nghiệm', g.vehicle?.license_plate);
      loadData(true);
    } catch (err: any) {
      toast.error('Gửi ping thất bại', err.message);
    } finally {
      setActionBusy(false);
    }
  };

  const alertCount = items.filter((i) => i.gps_status !== 'ONLINE').length;
  const showAllPlates = zoom >= PLATE_ZOOM_THRESHOLD;

  // Compute visible map tiles
  const centerWorld = latLngToWorldPx(center.lat, center.lng, zoom);
  const topLeftWorldX = centerWorld.x - mapSize.width / 2;
  const topLeftWorldY = centerWorld.y - mapSize.height / 2;
  const maxTileIndex = Math.pow(2, zoom) - 1;

  const startTileX = Math.max(0, Math.floor(topLeftWorldX / TILE_SIZE));
  const endTileX = Math.min(maxTileIndex, Math.floor((topLeftWorldX + mapSize.width) / TILE_SIZE));
  const startTileY = Math.max(0, Math.floor(topLeftWorldY / TILE_SIZE));
  const endTileY = Math.min(maxTileIndex, Math.floor((topLeftWorldY + mapSize.height) / TILE_SIZE));

  const tiles: { x: number; y: number; left: number; top: number }[] = [];
  for (let tx = startTileX; tx <= endTileX; tx++) {
    for (let ty = startTileY; ty <= endTileY; ty++) {
      tiles.push({
        x: tx,
        y: ty,
        left: tx * TILE_SIZE - topLeftWorldX,
        top: ty * TILE_SIZE - topLeftWorldY,
      });
    }
  }

  const projectToScreen = (lat: number, lng: number) => {
    const p = latLngToWorldPx(lat, lng, zoom);
    return {
      left: p.x - topLeftWorldX,
      top: p.y - topLeftWorldY,
    };
  };

  const geofenceCenter = projectToScreen(DALAT_CENTER.lat, DALAT_CENTER.lng);
  const geofenceRadiusPx = (GEOFENCE_RADIUS_KM * 1000) / metersPerPixel(DALAT_CENTER.lat, zoom);

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Giám sát định vị GPS đội xe
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="h-10 px-3 rounded-md bg-canvas border border-hairline text-xs text-ink inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
              className="accent-ink"
            />
            <span>Tự động cập nhật</span>
            <select
              value={refreshSeconds}
              onChange={(e) => setRefreshSeconds(Number(e.target.value) as 15 | 20 | 30)}
              disabled={!autoRefresh}
              className="bg-transparent border border-hairline rounded-xs px-1 py-0.5 text-xs disabled:opacity-50"
            >
              <option value={15}>15 giây</option>
              <option value={20}>20 giây</option>
              <option value={30}>30 giây</option>
            </select>
          </label>
          <button
            onClick={() => loadData()}
            disabled={loading}
            className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
            <span>Cập nhật tọa độ</span>
          </button>
        </div>
      </div>

      {(lastUpdatedAt || loadError) && (
        <div className="flex flex-wrap items-center gap-3 text-xs -mt-3">
          {lastUpdatedAt && (
            <span className="text-subtle">
              Cập nhật lúc {lastUpdatedAt.toLocaleTimeString('vi-VN')}
              {autoRefresh ? ` · tự làm mới mỗi ${refreshSeconds} giây` : ' · đã tắt tự làm mới'}
            </span>
          )}
          {loadError && (
            <span className="px-2 py-0.5 rounded-xs bg-danger-bg text-danger border border-danger-border">
              {loadError}
            </span>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          {(
            [
              { key: 'ALL', label: `Tất cả xe (${items.length})` },
              {
                key: 'RENTED',
                label: `Đang cho thuê (${items.filter((i) => i.vehicle?.status === 'RENTED').length})`,
              },
              { key: 'ALERT', label: `Cảnh báo GPS (${alertCount})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm ${statusFilter === tab.key
                ? 'bg-ink text-white'
                : 'text-muted hover:text-ink hover:bg-surface-soft'
                }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Interactive Regional Map */}
        <div className="lg:col-span-2 bg-canvas border border-hairline rounded-md p-4 space-y-3 shadow-subtle">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-ink flex items-center gap-1.5">
              <Navigation className="w-4 h-4 text-info" />
              <span>Bản đồ khu vực</span>
            </span>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="px-2 py-0.5 rounded-xs bg-surface-soft border border-hairline text-muted font-medium">
                {getZoomScopeLabel(zoom)} (Z{zoom})
              </span>
              <span className="text-subtle font-mono tabular-nums hidden sm:inline">
                {center.lat.toFixed(3)}°N, {center.lng.toFixed(3)}°E
              </span>
            </div>
          </div>

          <div
            ref={mapContainerRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`relative w-full h-[440px] rounded-sm border border-hairline bg-[#e8eef5] overflow-hidden select-none touch-none overscroll-contain ${isDragging ? 'cursor-grabbing' : 'cursor-grab'
              }`}
          >
            {/* Subtle fallback coordinate grid underneath tiles */}
            <svg className="absolute inset-0 w-full h-full opacity-35 pointer-events-none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern id="gpsFallbackGrid" width="48" height="48" patternUnits="userSpaceOnUse">
                  <path d="M 48 0 L 0 0 0 48" fill="none" stroke="#94a3b8" strokeWidth="0.6" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#gpsFallbackGrid)" />
            </svg>

            {/* Carto Voyager / Custom Map Tiles */}
            <div className="absolute inset-0 pointer-events-none">
              {tiles.map((t) => (
                <img
                  key={`${zoom}-${t.x}-${t.y}`}
                  src={getTileUrl(zoom, t.x, t.y)}
                  alt=""
                  draggable={false}
                  width={TILE_SIZE}
                  height={TILE_SIZE}
                  style={{
                    position: 'absolute',
                    left: t.left,
                    top: t.top,
                    width: TILE_SIZE,
                    height: TILE_SIZE,
                  }}
                  className="max-w-none"
                />
              ))}
            </div>

            {/* Đà Lạt Geofence Overlay */}
            <svg className="absolute inset-0 w-full h-full pointer-events-none">
              <circle
                cx={geofenceCenter.left}
                cy={geofenceCenter.top}
                r={Math.max(8, geofenceRadiusPx)}
                fill="rgba(37, 99, 235, 0.08)"
                stroke="#2563eb"
                strokeDasharray="6 4"
                strokeWidth="1.75"
              />
            </svg>

            {/* Regional Reference Labels */}
            {REGIONAL_MARKERS.filter((m) => zoom >= m.minZoom && zoom <= m.maxZoom).map((lm) => {
              const pos = projectToScreen(lm.lat, lm.lng);
              if (
                pos.left < -60 ||
                pos.left > mapSize.width + 60 ||
                pos.top < -30 ||
                pos.top > mapSize.height + 30
              ) {
                return null;
              }
              return (
                <div
                  key={lm.name}
                  style={{ left: pos.left, top: pos.top }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none z-[5]"
                >
                  <span className="px-1.5 py-0.5 rounded-xs bg-white/85 border border-hairline text-[10px] font-medium text-ink shadow-xs whitespace-nowrap">
                    {lm.name}
                  </span>
                </div>
              );
            })}

            {/* Vehicle GPS Pins — compact dots when zoomed out, full license plate at Z >= 14 or when selected */}
            {filtered.map((g) => {
              const pos = projectToScreen(g.lat, g.lng);
              if (
                pos.left < -80 ||
                pos.left > mapSize.width + 80 ||
                pos.top < -40 ||
                pos.top > mapSize.height + 40
              ) {
                return null;
              }
              const isSelected = selected?.vehicle_id === g.vehicle_id;
              const isAlert = g.gps_status !== 'ONLINE';
              const isRented = g.vehicle?.status === 'RENTED';
              const showPlate = showAllPlates || isSelected;
              const plate = g.vehicle?.license_plate || g.vehicle_id.slice(0, 6);

              if (!showPlate) {
                return (
                  <button
                    key={g.vehicle_id}
                    type="button"
                    onClick={() => handleSelectVehicle(g, false)}
                    title={`${plate} — ${g.location_label}`}
                    aria-label={`Xe ${plate}`}
                    style={{ left: pos.left, top: pos.top }}
                    className="group absolute -translate-x-1/2 -translate-y-1/2 z-10 hover:z-30 p-1 focus:outline-none"
                  >
                    <span className="relative flex items-center justify-center">
                      {isAlert && (
                        <span className="absolute w-5 h-5 rounded-full bg-danger/40 animate-ping" />
                      )}
                      <span
                        className={`w-3.5 h-3.5 rounded-full border-2 border-white shadow-md transition-transform group-hover:scale-125 ${isAlert
                          ? 'bg-danger'
                          : isRented
                            ? 'bg-info'
                            : 'bg-success'
                          }`}
                      />
                    </span>
                    <span className="pointer-events-none opacity-0 group-hover:opacity-100 transition-opacity absolute left-1/2 -translate-x-1/2 -top-7 px-1.5 py-0.5 rounded-xs bg-ink text-white text-[10px] font-mono font-medium whitespace-nowrap shadow-md">
                      {plate}
                    </span>
                  </button>
                );
              }

              return (
                <button
                  key={g.vehicle_id}
                  type="button"
                  onClick={() => handleSelectVehicle(g, false)}
                  style={{ left: pos.left, top: pos.top }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-full text-[11px] font-mono font-semibold shadow-md transition-transform flex items-center gap-1 whitespace-nowrap ${isSelected ? 'scale-105 z-20 ring-2 ring-ink ring-offset-1' : 'z-15 hover:scale-105'
                    } ${isAlert
                      ? 'bg-danger text-white'
                      : isRented
                        ? 'bg-info text-white'
                        : 'bg-canvas text-ink border border-border-strong'
                    }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${isAlert ? 'bg-white animate-ping' : isRented ? 'bg-emerald-300' : 'bg-success'
                      }`}
                  />
                  <span>{plate}</span>
                </button>
              );
            })}

            {/* Top-left Quick View Presets */}
            <div className="absolute top-3 left-3 z-30 flex items-center gap-1.5 bg-canvas/95 backdrop-blur-xs border border-hairline rounded-md p-1 shadow-sm">
              <button
                type="button"
                onClick={handleResetDaLat}
                className="px-2 py-1 rounded-xs text-[11px] font-medium text-ink hover:bg-surface-soft inline-flex items-center gap-1 transition-colors"
                title="Thu phóng về khu vực TP. Đà Lạt"
              >
                <MapPin className="w-3 h-3 text-info" />
                <span>Đà Lạt</span>
              </button>
              <button
                type="button"
                onClick={handleRegionalView}
                className="px-2 py-1 rounded-xs text-[11px] font-medium text-ink hover:bg-surface-soft inline-flex items-center gap-1 transition-colors"
                title="Thu nhỏ xem toàn tỉnh Lâm Đồng và các tỉnh lân cận"
              >
                <Globe className="w-3 h-3 text-muted" />
                <span>Toàn vùng</span>
              </button>
              {selected && (
                <button
                  type="button"
                  onClick={handleFocusSelected}
                  className="px-2 py-1 rounded-xs text-[11px] font-medium text-link hover:bg-info-bg/60 inline-flex items-center gap-1 transition-colors"
                  title="Phóng to tập trung vào xe đang chọn"
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Tâm xe</span>
                </button>
              )}
            </div>

            {/* Top-right Zoom Controls (+ / -) */}
            <div className="absolute top-3 right-3 z-30 flex flex-col bg-canvas/95 backdrop-blur-xs border border-hairline rounded-md shadow-sm overflow-hidden">
              <button
                type="button"
                onClick={handleZoomIn}
                disabled={zoom >= MAX_ZOOM}
                aria-label="Phóng to bản đồ"
                title="Phóng to bản đồ"
                className="w-8 h-8 flex items-center justify-center text-ink hover:bg-surface-soft disabled:opacity-40 disabled:cursor-not-allowed border-b border-hairline transition-colors"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleZoomOut}
                disabled={zoom <= MIN_ZOOM}
                aria-label="Thu nhỏ bản đồ"
                title="Thu nhỏ bản đồ"
                className="w-8 h-8 flex items-center justify-center text-ink hover:bg-surface-soft disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
            </div>

            {/* Bottom Legend & Attribution */}
            <div className="absolute bottom-2.5 left-3 right-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
              <div className="flex items-center gap-3 px-2.5 py-1 rounded-sm bg-canvas/90 backdrop-blur-xs border border-hairline text-[10px] text-body shadow-xs">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-info" /> Đang thuê
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-success" /> Tại bãi
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-danger" /> Cảnh báo
                </span>
              </div>
              <span className="px-2 py-0.5 rounded-xs bg-canvas/85 text-[10px] text-subtle border border-hairline/60">
                {CUSTOM_TILE_TEMPLATE ? 'Bản đồ khu vực Việt Nam' : '© OpenStreetMap · Khu vực đất liền VN'}
              </span>
            </div>
          </div>

          {/* Selected Vehicle Telemetry Bar */}
          {selected && (
            <div className="p-4 bg-surface-soft border border-hairline rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-mono font-semibold text-ink text-sm px-2 py-0.5 bg-canvas border border-border-strong rounded-xs">
                    {selected.vehicle?.license_plate}
                  </span>
                  <span className="text-muted font-medium">
                    {selected.vehicle?.model?.model_name}
                  </span>
                  <StatusBadge meta={GPS_STATUS_META[selected.gps_status]} fallback={selected.gps_status} />
                </div>
                <div className="text-body flex items-center gap-1.5 pt-0.5">
                  <MapPin className="w-3.5 h-3.5 text-info shrink-0" />
                  <span>{selected.location_label}</span>
                </div>
                {(() => {
                  const ag = rentalByVehicle[selected.vehicle_id];
                  if (!ag) return null;
                  return (
                    <div
                      className={`mt-1 p-2 rounded-xs border flex flex-wrap items-center gap-x-3 gap-y-1 ${
                        selected.gps_status !== 'ONLINE'
                          ? 'bg-danger-bg/40 border-danger-border'
                          : 'bg-canvas border-hairline'
                      }`}
                    >
                      <span className="inline-flex items-center gap-1 text-ink font-medium">
                        <User className="w-3.5 h-3.5 text-muted" />
                        {ag.customer?.full_name || 'Khách thuê'}
                      </span>
                      {ag.customer?.phone && (
                        <a
                          href={`tel:${ag.customer.phone}`}
                          className="inline-flex items-center gap-1 text-link hover:underline"
                        >
                          <Phone className="w-3.5 h-3.5" />
                          {ag.customer.phone}
                        </a>
                      )}
                      <span className="text-subtle">
                        <Highlight>
                          HĐ #{ag.agreement_id.slice(0, 8).toUpperCase()} · trả dự kiến{' '}
                          {new Date(ag.expected_return_at).toLocaleString('vi-VN')}
                        </Highlight>
                      </span>
                      <Link href="/rentals" className="inline-flex items-center gap-1 text-link hover:underline">
                        <FileText className="w-3.5 h-3.5" />
                        Hợp đồng
                      </Link>
                      <Link href="/customers" className="inline-flex items-center gap-1 text-link hover:underline">
                        <User className="w-3.5 h-3.5" />
                        Hồ sơ khách
                      </Link>
                    </div>
                  );
                })()}
                <div className="text-[11px] text-subtle flex flex-wrap gap-3 font-mono tabular-nums">
                  <span>Tọa độ: {selected.lat.toFixed(4)}, {selected.lng.toFixed(4)}</span>
                  <span>Tốc độ: {selected.speed_kmh} km/h</span>
                  <span className="inline-flex items-center gap-1">
                    <Battery className="w-3 h-3" /> Pin GPS: {selected.battery_percent}%
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <a
                  href={`https://www.google.com/maps?q=${selected.lat},${selected.lng}`}
                  target="_blank"
                  rel="noreferrer"
                  className="h-8 px-2.5 rounded-sm border border-hairline bg-canvas hover:bg-surface-strong text-ink inline-flex items-center gap-1"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Google Maps
                </a>
                <button
                  onClick={() => handleTestPing(selected)}
                  disabled={actionBusy}
                  className="h-8 px-2.5 rounded-sm border border-hairline bg-canvas hover:bg-surface-strong text-ink inline-flex items-center gap-1 disabled:opacity-50"
                  title="Gửi một bản tin vị trí thử nghiệm tại tọa độ hiện tại"
                >
                  <Send className="w-3.5 h-3.5" />
                  Ping thử nghiệm
                </button>
                {isManagerUp &&
                  (selected.gps_status === 'ONLINE' ? (
                    <button
                      onClick={() => handleSetGpsStatus(selected.vehicle_id, 'SIGNAL_LOST')}
                      disabled={actionBusy}
                      className="h-8 px-2.5 rounded-sm bg-danger-bg border border-danger-border text-danger font-medium disabled:opacity-50"
                    >
                      Đánh dấu mất tín hiệu
                    </button>
                  ) : (
                    <button
                      onClick={() => handleSetGpsStatus(selected.vehicle_id, 'ONLINE')}
                      disabled={actionBusy}
                      className="h-8 px-2.5 rounded-sm bg-success-bg border border-success-border text-success font-medium disabled:opacity-50"
                    >
                      Khôi phục GPS
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Vehicle GPS Device List (Enhanced Visual Hierarchy) */}
        <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle flex flex-col max-h-[600px]">
          <div className="px-4 py-3 bg-surface-soft border-b border-hairline flex items-center justify-between">
            <span className="text-xs font-semibold text-ink">
              Danh sách thiết bị định vị
            </span>
            <span className="px-2 py-0.5 rounded-full bg-canvas border border-hairline text-[11px] font-mono font-medium text-muted tabular-nums">
              {filtered.length} xe
            </span>
          </div>
          <div className="divide-y divide-hairline overflow-y-auto flex-1">
            {filtered.map((g) => {
              const isSelected = selected?.vehicle_id === g.vehicle_id;
              const isAlert = g.gps_status !== 'ONLINE';
              const lowBattery = g.battery_pct < 25;
              const vehicleMeta = g.vehicle?.status
                ? VEHICLE_STATUS_META[g.vehicle.status]
                : undefined;

              return (
                <button
                  key={g.vehicle_id}
                  type="button"
                  onClick={() => handleSelectVehicle(g, true)}
                  className={`w-full text-left p-3.5 transition-colors space-y-2 border-l-2 ${isSelected
                    ? 'bg-info-bg/40 border-l-info-border'
                    : isAlert
                      ? 'bg-danger-bg/15 border-l-danger hover:bg-danger-bg/25'
                      : 'border-l-transparent hover:bg-surface-soft'
                    }`}
                >
                  {/* Top Row: Plate + GPS Signal Status */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <span className="inline-block font-mono text-xs font-semibold text-ink px-2 py-0.5 rounded-xs bg-surface-soft border border-border-strong">
                        {g.vehicle?.license_plate}
                      </span>
                      {g.vehicle?.model?.model_name && (
                        <div className="text-[11px] text-muted truncate mt-1">
                          {g.vehicle.model.model_name}
                        </div>
                      )}
                    </div>

                    {g.gps_status === 'ONLINE' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-success-bg text-success border border-success-border shrink-0">
                        <Radio className="w-3 h-3" />
                        Trực tuyến
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-danger-bg text-danger border border-danger-border shrink-0">
                        {g.gps_status === 'SIGNAL_LOST' ? (
                          <WifiOff className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        {GPS_STATUS_META[g.gps_status]?.label || g.gps_status}
                      </span>
                    )}
                  </div>

                  {/* Middle Row: Clear Location */}
                  <div className="flex items-start gap-1.5 text-xs text-ink/90 leading-snug">
                    <MapPin className="w-3.5 h-3.5 text-muted shrink-0 mt-0.5" />
                    <span className="line-clamp-2">{g.location_label}</span>
                  </div>

                  {/* Bottom Row: Vehicle Operational Status + Speed + Battery */}
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-hairline/70">
                    {vehicleMeta ? (
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium border ${vehicleMeta.className}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${vehicleMeta.dotClass}`} />
                        {vehicleMeta.label}
                      </span>
                    ) : (
                      <span className="text-[10px] text-subtle">--</span>
                    )}

                    <div className="flex items-center gap-2.5 text-[11px] font-mono tabular-nums text-muted shrink-0">
                      <span className="inline-flex items-center gap-1" title="Tốc độ hiện tại">
                        <Gauge className="w-3 h-3 text-subtle" />
                        {g.speed_kmh} km/h
                      </span>
                      <span
                        className={`inline-flex items-center gap-0.5 ${lowBattery ? 'text-danger font-semibold' : 'text-muted'
                          }`}
                        title="Pin thiết bị GPS"
                      >
                        <Battery className="w-3 h-3" />
                        {g.battery_percent}%
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
