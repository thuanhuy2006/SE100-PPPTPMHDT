'use client';

import React, { useEffect, useState } from 'react';
import {
  Navigation,
  RefreshCw,
  AlertTriangle,
  Radio,
  WifiOff,
  ExternalLink,
  Battery,
} from 'lucide-react';
import {
  fetchFleetGps,
  toggleGpsAlertDemo,
  type HydratedVehicleGps,
} from '@/services/fleet.service';
import { GPS_STATUS_META, VEHICLE_STATUS_META, StatusBadge } from '@/lib/labels';

// Map Đà Lạt lat/lng bounds to percentage coordinates on our offline-safe interactive map
const MIN_LAT = 11.86;
const MAX_LAT = 11.96;
const MIN_LNG = 108.41;
const MAX_LNG = 108.55;

function toPercent(lat: number, lng: number) {
  const x = Math.min(94, Math.max(6, ((lng - MIN_LNG) / (MAX_LNG - MIN_LNG)) * 100));
  const y = Math.min(92, Math.max(8, (1 - (lat - MIN_LAT) / (MAX_LAT - MIN_LAT)) * 100));
  return { x, y };
}

const LANDMARKS = [
  { name: 'Chợ Đêm & Hồ Xuân Hương', lat: 11.944, lng: 108.44 },
  { name: 'Bến xe Liên tỉnh Đà Lạt', lat: 11.928, lng: 108.445 },
  { name: 'Hồ Tuyền Lâm', lat: 11.897, lng: 108.431 },
  { name: 'Đồi chè Cầu Đất', lat: 11.871, lng: 108.532 },
];

export default function FleetGpsPage() {
  const [items, setItems] = useState<HydratedVehicleGps[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'RENTED' | 'ALERT'>('ALL');
  const [loading, setLoading] = useState(true);

  const loadData = async () => {
    setLoading(true);
    try {
      const list = await fetchFleetGps();
      setItems(list);
      if (!selectedId && list.length > 0) {
        const rented = list.find((g) => g.vehicle?.status === 'RENTED') || list[0];
        setSelectedId(rented.vehicle_id);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const filtered = items.filter((g) => {
    if (statusFilter === 'RENTED') return g.vehicle?.status === 'RENTED';
    if (statusFilter === 'ALERT') return g.gps_status !== 'ONLINE';
    return true;
  });

  const selected = items.find((g) => g.vehicle_id === selectedId) || filtered[0] || null;

  const handleSimulate = async (
    vehicleId: string,
    nextStatus: 'ONLINE' | 'SIGNAL_LOST' | 'OUT_OF_ZONE',
  ) => {
    await toggleGpsAlertDemo(vehicleId, nextStatus);
    loadData();
  };

  const alertCount = items.filter((i) => i.gps_status !== 'ONLINE').length;

  return (
    <div className="space-y-6 font-sans">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-hairline">
        <div>
          <h1 className="text-2xl font-medium text-ink tracking-tight">
            Giám sát định vị GPS đội xe (TP. Đà Lạt)
          </h1>
          <p className="text-sm text-muted mt-0.5">
            Theo dõi vị trí thời gian thực, tín hiệu thiết bị định vị và cảnh báo xe ra khỏi địa bàn hoặc mất tín hiệu
          </p>
        </div>

        <button
          onClick={loadData}
          disabled={loading}
          className="h-10 px-3 rounded-md bg-canvas border border-hairline hover:bg-surface-soft text-ink text-sm font-medium inline-flex items-center gap-1.5"
        >
          <RefreshCw className={`w-4 h-4 text-muted ${loading ? 'animate-spin' : ''}`} />
          <span>Cập nhật tọa độ</span>
        </button>
      </div>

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
              className={`px-3 py-1.5 text-xs font-medium rounded-sm ${
                statusFilter === tab.key
                  ? 'bg-ink text-white'
                  : 'text-muted hover:text-ink hover:bg-surface-soft'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <span className="text-xs text-subtle">
          Thiết bị định vị GPS 4G tích hợp trên 100% xe máy
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Offline-safe Interactive Đà Lạt Radar Map */}
        <div className="lg:col-span-2 bg-canvas border border-hairline rounded-md p-4 space-y-3 shadow-subtle">
          <div className="flex items-center justify-between text-xs">
            <span className="font-medium text-ink flex items-center gap-1.5">
              <Navigation className="w-4 h-4 text-info" />
              Bản đồ trực tuyến khu vực TP. Đà Lạt (Geofence Lâm Đồng)
            </span>
            <span className="text-[11px] text-subtle font-mono">
              11.86°N – 11.96°N | 108.41°E – 108.55°E
            </span>
          </div>

          <div className="relative w-full h-[380px] rounded-sm border border-hairline bg-[#eef3f8] overflow-hidden">
            {/* Subtle coordinate grid */}
            <svg className="absolute inset-0 w-full h-full opacity-40" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <pattern id="gpsGrid" width="40" height="40" patternUnits="userSpaceOnUse">
                  <path d="M 40 0 L 0 0 0 40" fill="none" stroke="#94a3b8" strokeWidth="0.6" />
                </pattern>
              </defs>
              <rect width="100%" height="100%" fill="url(#gpsGrid)" />
              {/* Geofence circle around Da Lat */}
              <ellipse
                cx="50%"
                cy="50%"
                rx="43%"
                ry="42%"
                fill="rgba(69, 143, 255, 0.06)"
                stroke="#458fff"
                strokeDasharray="6 4"
                strokeWidth="1.5"
              />
            </svg>

            {/* Landmarks */}
            {LANDMARKS.map((lm) => {
              const pos = toPercent(lm.lat, lm.lng);
              return (
                <div
                  key={lm.name}
                  style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 pointer-events-none"
                >
                  <span className="px-1.5 py-0.5 rounded-xs bg-white/80 border border-hairline text-[10px] text-subtle whitespace-nowrap">
                    {lm.name}
                  </span>
                </div>
              );
            })}

            {/* Vehicle Pins */}
            {filtered.map((g) => {
              const pos = toPercent(g.lat, g.lng);
              const isSelected = selected?.vehicle_id === g.vehicle_id;
              const isAlert = g.gps_status !== 'ONLINE';
              const isRented = g.vehicle?.status === 'RENTED';
              return (
                <button
                  key={g.vehicle_id}
                  type="button"
                  onClick={() => setSelectedId(g.vehicle_id)}
                  style={{ left: `${pos.x}%`, top: `${pos.y}%` }}
                  className={`absolute -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-full text-[11px] font-mono font-medium shadow-sm transition-transform flex items-center gap-1 ${
                    isSelected ? 'scale-110 z-20 ring-2 ring-ink' : 'z-10 hover:scale-105'
                  } ${
                    isAlert
                      ? 'bg-danger text-white'
                      : isRented
                        ? 'bg-info text-white'
                        : 'bg-canvas text-ink border border-border-strong'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isAlert ? 'bg-white animate-ping' : isRented ? 'bg-emerald-300' : 'bg-success'
                    }`}
                  />
                  <span>{g.vehicle?.license_plate || g.vehicle_id.slice(0, 6)}</span>
                </button>
              );
            })}
          </div>

          {/* Selected Vehicle Telemetry Bar */}
          {selected && (
            <div className="p-4 bg-surface-soft border border-hairline rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-medium text-ink text-sm">
                    {selected.vehicle?.license_plate}
                  </span>
                  <span className="text-muted">
                    {selected.vehicle?.model?.model_name}
                  </span>
                  <StatusBadge meta={GPS_STATUS_META[selected.gps_status]} fallback={selected.gps_status} />
                </div>
                <div className="text-body">{selected.location_label}</div>
                <div className="text-[11px] text-subtle flex flex-wrap gap-3 font-mono">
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
                {selected.gps_status === 'ONLINE' ? (
                  <button
                    onClick={() => handleSimulate(selected.vehicle_id, 'SIGNAL_LOST')}
                    className="h-8 px-2.5 rounded-sm bg-danger-bg border border-danger-border text-danger font-medium"
                  >
                    Giả lập mất tín hiệu
                  </button>
                ) : (
                  <button
                    onClick={() => handleSimulate(selected.vehicle_id, 'ONLINE')}
                    className="h-8 px-2.5 rounded-sm bg-success-bg border border-success-border text-success font-medium"
                  >
                    Khôi phục GPS
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Vehicle GPS List */}
        <div className="bg-canvas border border-hairline rounded-md overflow-hidden shadow-subtle flex flex-col max-h-[520px]">
          <div className="px-4 py-3 bg-surface-soft border-b border-hairline text-xs font-medium text-muted">
            Danh sách thiết bị định vị ({filtered.length})
          </div>
          <div className="divide-y divide-hairline overflow-y-auto flex-1">
            {filtered.map((g) => {
              const isSelected = selected?.vehicle_id === g.vehicle_id;
              return (
                <button
                  key={g.vehicle_id}
                  type="button"
                  onClick={() => setSelectedId(g.vehicle_id)}
                  className={`w-full text-left p-3.5 transition-colors space-y-1 ${
                    isSelected ? 'bg-info-bg/50' : 'hover:bg-surface-soft'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-medium text-ink">
                      {g.vehicle?.license_plate}
                    </span>
                    {g.gps_status === 'ONLINE' ? (
                      <span className="inline-flex items-center gap-1 text-[11px] text-success font-medium">
                        <Radio className="w-3 h-3" /> Trực tuyến
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-danger font-medium">
                        {g.gps_status === 'SIGNAL_LOST' ? (
                          <WifiOff className="w-3 h-3" />
                        ) : (
                          <AlertTriangle className="w-3 h-3" />
                        )}
                        {GPS_STATUS_META[g.gps_status]?.label || g.gps_status}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-body truncate">{g.location_label}</div>
                  <div className="text-[10px] text-subtle flex justify-between">
                    <span>
                      Trạng thái:{' '}
                      {g.vehicle?.status ? VEHICLE_STATUS_META[g.vehicle.status]?.label : '--'}
                    </span>
                    <span className="font-mono">{g.speed_kmh} km/h</span>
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
