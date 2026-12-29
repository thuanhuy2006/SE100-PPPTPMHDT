import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { GpsStatus, VehicleGps } from '@shared/types';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { GpsPingDto } from './dto/gps-ping.dto';
import { UpdateGpsStatusDto } from './dto/update-gps-status.dto';
import { QueryGpsDto } from './dto/query-gps.dto';
import {
  assertBranchAccess,
  BranchScopedUser,
  resolveScopedBranchId,
} from '../../core/auth/branch-scope.helper';
import { publishChange } from '../../core/realtime/realtime-hub';

const GPS_BRANCH_DENIED = 'Bạn không có quyền xem hoặc cập nhật định vị xe thuộc chi nhánh khác';

const EARTH_RADIUS_KM = 6371;
const DEFAULT_CENTER_LAT = 11.922;
const DEFAULT_CENTER_LNG = 108.455;
const DEFAULT_GEOFENCE_RADIUS_KM = 18;
const DEFAULT_SIGNAL_LOST_MINUTES = 30;

/**
 * Pure Haversine distance in kilometers between two WGS84 coordinates.
 */
export function calculateHaversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

@Injectable()
export class VehicleGpsService {
  private readonly logger = new Logger(VehicleGpsService.name);

  constructor(
    private readonly supabaseService: SupabaseService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  private getGeofenceConfig() {
    const centerLat = Number(
      this.configService?.get<string>('GPS_GEOFENCE_CENTER_LAT') ?? DEFAULT_CENTER_LAT,
    );
    const centerLng = Number(
      this.configService?.get<string>('GPS_GEOFENCE_CENTER_LNG') ?? DEFAULT_CENTER_LNG,
    );
    const radiusKm = Number(
      this.configService?.get<string>('GPS_GEOFENCE_RADIUS_KM') ?? DEFAULT_GEOFENCE_RADIUS_KM,
    );
    return {
      centerLat: Number.isFinite(centerLat) ? centerLat : DEFAULT_CENTER_LAT,
      centerLng: Number.isFinite(centerLng) ? centerLng : DEFAULT_CENTER_LNG,
      radiusKm: Number.isFinite(radiusKm) && radiusKm > 0 ? radiusKm : DEFAULT_GEOFENCE_RADIUS_KM,
    };
  }

  private normalizeRow(row: any): VehicleGps {
    const { centerLat, centerLng } = this.getGeofenceConfig();
    const lat = Number(row.lat);
    const lng = Number(row.lng);
    const batteryPct = Number(row.battery_pct ?? row.battery_percent ?? 100);
    const distanceKm =
      Number.isFinite(lat) && Number.isFinite(lng)
        ? Math.round(calculateHaversineDistanceKm(centerLat, centerLng, lat, lng) * 100) / 100
        : undefined;

    return {
      ...row,
      lat,
      lng,
      speed_kmh: Number(row.speed_kmh ?? 0),
      battery_pct: batteryPct,
      battery_percent: batteryPct,
      distance_from_center_km: distanceKm,
    } as VehicleGps;
  }

  async findAll(query: QueryGpsDto = {}, user?: BranchScopedUser): Promise<VehicleGps[]> {
    const branchId = resolveScopedBranchId(user, query.branchId);
    let req = this.supabaseService
      .getClient()
      .from('vehicle_gps')
      .select('*, vehicle:vehicles(*, model:vehicle_models(*), branch:branches(*))');

    if (query.gpsStatus) {
      req = req.eq('gps_status', query.gpsStatus);
    }

    const { data, error } = await req.order('last_ping_at', { ascending: false });
    if (error) {
      throw new BadRequestException(`Không thể truy vấn danh sách GPS xe: ${error.message}`);
    }

    let rows = (data || []).map((row: any) => this.normalizeRow(row));
    if (branchId) {
      rows = rows.filter((g) => g.vehicle?.current_branch_id === branchId);
    }
    return rows;
  }

  async findOne(vehicleId: string, user?: BranchScopedUser): Promise<VehicleGps> {
    const { data, error } = await this.supabaseService
      .getClient()
      .from('vehicle_gps')
      .select('*, vehicle:vehicles(*, model:vehicle_models(*), branch:branches(*))')
      .eq('vehicle_id', vehicleId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy dữ liệu GPS của xe '${vehicleId}'`);
    }

    assertBranchAccess(user, [data.vehicle?.current_branch_id], GPS_BRANCH_DENIED);
    return this.normalizeRow(data);
  }

  async recordPing(
    vehicleId: string,
    dto: GpsPingDto,
    user?: BranchScopedUser,
  ): Promise<VehicleGps> {
    const client = this.supabaseService.getClient();

    const { data: vehicle, error: vehErr } = await client
      .from('vehicles')
      .select('vehicle_id, current_branch_id')
      .eq('vehicle_id', vehicleId)
      .single();

    if (vehErr || !vehicle) {
      throw new NotFoundException(`Không tìm thấy xe '${vehicleId}'`);
    }

    assertBranchAccess(user, [vehicle.current_branch_id], GPS_BRANCH_DENIED);

    const { centerLat, centerLng, radiusKm } = this.getGeofenceConfig();
    const distanceKm = calculateHaversineDistanceKm(centerLat, centerLng, dto.lat, dto.lng);
    const gpsStatus: GpsStatus = distanceKm > radiusKm ? 'OUT_OF_ZONE' : 'ONLINE';
    const batteryPct = Math.round(dto.battery_pct ?? dto.battery_percent ?? 100);
    const nowIso = new Date().toISOString();

    const { data, error } = await client
      .from('vehicle_gps')
      .upsert(
        {
          vehicle_id: vehicleId,
          lat: dto.lat,
          lng: dto.lng,
          speed_kmh: dto.speed_kmh ?? 0,
          battery_pct: batteryPct,
          location_label:
            dto.location_label ??
            (gpsStatus === 'OUT_OF_ZONE'
              ? `Ngoài vùng geofence (${Math.round(distanceKm * 10) / 10} km)`
              : null),
          gps_status: gpsStatus,
          last_ping_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: 'vehicle_id' },
      )
      .select('*, vehicle:vehicles(*, model:vehicle_models(*), branch:branches(*))')
      .single();

    if (error || !data) {
      throw new BadRequestException(error?.message || 'Không thể ghi nhận tín hiệu GPS');
    }
    // Vị trí bình thường do trang GPS tự làm mới định kỳ, chỉ báo ngay khi xe ra khỏi vùng
    if (gpsStatus !== 'ONLINE') {
      void publishChange(client, [{ table: 'vehicle_gps', match: { vehicle_id: vehicleId } }]);
    }

    return this.normalizeRow(data);
  }

  async updateStatus(
    vehicleId: string,
    dto: UpdateGpsStatusDto,
    user?: BranchScopedUser,
  ): Promise<VehicleGps> {
    await this.findOne(vehicleId, user);

    const payload: Record<string, any> = {
      gps_status: dto.gps_status,
      updated_at: new Date().toISOString(),
    };
    if (dto.location_label !== undefined) payload.location_label = dto.location_label;
    if (dto.speed_kmh !== undefined) payload.speed_kmh = dto.speed_kmh;
    if (dto.gps_status === 'SIGNAL_LOST' && dto.speed_kmh === undefined) {
      payload.speed_kmh = 0;
    }

    const { data, error } = await this.supabaseService
      .getClient()
      .from('vehicle_gps')
      .update(payload)
      .eq('vehicle_id', vehicleId)
      .select('*, vehicle:vehicles(*, model:vehicle_models(*), branch:branches(*))')
      .single();

    if (error || !data) {
      throw new BadRequestException(error?.message || 'Không thể cập nhật trạng thái GPS');
    }
    void publishChange(this.supabaseService.getClient(), [
      { table: 'vehicle_gps', match: { vehicle_id: vehicleId } },
    ]);

    return this.normalizeRow(data);
  }

  /**
   * [BE1-07] Cron helper: đánh dấu SIGNAL_LOST cho các xe không ping quá timeoutMinutes.
   */
  async evaluateSignalLostVehicles(timeoutMinutes?: number): Promise<string[]> {
    const minutes =
      timeoutMinutes ??
      Number(
        this.configService?.get<string>('GPS_SIGNAL_LOST_TIMEOUT_MINUTES') ??
          DEFAULT_SIGNAL_LOST_MINUTES,
      );
    const effectiveMinutes = Number.isFinite(minutes) && minutes > 0 ? minutes : DEFAULT_SIGNAL_LOST_MINUTES;
    const cutoffIso = new Date(Date.now() - effectiveMinutes * 60 * 1000).toISOString();

    const client = this.supabaseService.getClient();
    const { data: staleRows, error } = await client
      .from('vehicle_gps')
      .select('vehicle_id, last_ping_at, gps_status')
      .neq('gps_status', 'SIGNAL_LOST')
      .lte('last_ping_at', cutoffIso);

    if (error) {
      this.logger.error(`Error scanning stale GPS signals: ${error.message}`);
      return [];
    }

    const vehicleIds = (staleRows || []).map((r: any) => r.vehicle_id).filter(Boolean);
    if (vehicleIds.length === 0) {
      return [];
    }

    const { error: updateError } = await client
      .from('vehicle_gps')
      .update({
        gps_status: 'SIGNAL_LOST',
        speed_kmh: 0,
        updated_at: new Date().toISOString(),
      })
      .in('vehicle_id', vehicleIds);

    if (updateError) {
      this.logger.error(`Error marking SIGNAL_LOST vehicles: ${updateError.message}`);
      return [];
    }
    void publishChange(client, [{ table: 'vehicle_gps', match: { vehicle_id: { in: vehicleIds } } }]);

    this.logger.warn(`[GPS] Marked ${vehicleIds.length} vehicle(s) as SIGNAL_LOST.`);
    return vehicleIds;
  }
}
