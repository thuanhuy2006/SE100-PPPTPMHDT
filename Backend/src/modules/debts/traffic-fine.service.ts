import { Injectable, Logger, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { SystemSettings, TrafficViolation, TrafficFineScanResult } from '@shared/types';
import { debtDueDate } from '../operations/return-money';
import { SystemSettingsService } from '../system-settings/system-settings.service';
import { withProcessingFee } from './traffic-fine-amount';
import { isFineRecorded } from './traffic-fine-duplicate';
import { publishChange } from '../../core/realtime/realtime-hub';

/**
 * ============================================================================
 * TRAFFIC FINE PROVIDER (PHẠT NGUỘI) - BE2-06
 * ============================================================================
 * Nguồn tra cứu phạt nguội theo biển số. Có 2 adapter:
 * - HttpTrafficFineAdapter: gọi API thật cấu hình qua TRAFFIC_FINE_API_URL.
 * - MockTrafficFineAdapter: dữ liệu giả lập nội bộ để test/demo khi chưa có API key.
 * ============================================================================
 */
export interface TrafficFineProvider {
  fetchViolations(licensePlates: string[]): Promise<TrafficViolation[]>;
}

/**
 * Adapter giả lập: khoảng 1/3 số biển số (chọn cố định theo biển số) có 1 vi phạm "hôm qua 10:00 UTC" với mã cố định theo ngày,
 * nên quét lại nhiều lần trong ngày luôn trả cùng mã vi phạm (phục vụ test chống trùng).
 */
export class MockTrafficFineAdapter implements TrafficFineProvider {
  constructor(private readonly seed?: TrafficViolation[]) {}

  async fetchViolations(licensePlates: string[]): Promise<TrafficViolation[]> {
    if (this.seed) {
      return this.seed.filter((v) => licensePlates.includes(v.license_plate));
    }

    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    yesterday.setUTCHours(10, 0, 0, 0);
    const day = yesterday.toISOString().slice(0, 10).replace(/-/g, '');

    const hasViolation = (plate: string) =>
      [...plate].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % 3 === 0;

    return licensePlates.filter(hasViolation).map((plate) => ({
      violation_code: `MOCK-${plate}-${day}`,
      license_plate: plate,
      violated_at: yesterday.toISOString(),
      fine_amount: 800000,
      location: 'Giả lập - Nút giao Hàng Xanh, TP.HCM',
      evidence_url: `https://example.com/traffic-fines/MOCK-${plate}-${day}.jpg`,
    }));
  }
}

/**
 * Adapter gọi API tra cứu phạt nguội thời gian thực.
 * Kỳ vọng API trả về mảng vi phạm (hoặc { data: [...] }) theo từng biển số.
 */
export class HttpTrafficFineAdapter implements TrafficFineProvider {
  constructor(
    private readonly apiUrl: string,
    private readonly apiKey?: string,
  ) {}

  async fetchViolations(licensePlates: string[]): Promise<TrafficViolation[]> {
    const results: TrafficViolation[] = [];

    for (const plate of licensePlates) {
      const url = `${this.apiUrl}?license_plate=${encodeURIComponent(plate)}`;
      const res = await fetch(url, {
        headers: this.apiKey ? { 'x-api-key': this.apiKey } : {},
      });

      if (!res.ok) {
        throw new Error(`Traffic fine API responded ${res.status} for ${plate}`);
      }

      const body: any = await res.json();
      const rows: any[] = Array.isArray(body) ? body : body?.data || [];
      for (const r of rows) {
        results.push({
          violation_code: String(r.violation_code),
          license_plate: r.license_plate || plate,
          violated_at: r.violated_at,
          // 0 nghĩa là nguồn chưa có số tiền phạt: không tạo nợ, để nhân viên nhập tay
          fine_amount: Number(r.fine_amount) || 0,
          location: r.location ?? null,
          evidence_url: r.evidence_url ?? null,
        });
      }
    }

    return results;
  }
}

/**
 * ============================================================================
 * TRAFFIC FINE SERVICE - BE2-06
 * ============================================================================
 * Tự động tra cứu phạt nguội, đối chiếu thời điểm vi phạm với thời gian thuê thực tế
 * [actual_pickup_at, actual_return_at] và sinh công nợ TRAFFIC_FINE (chống trùng lặp).
 * ============================================================================
 */
@Injectable()
export class TrafficFineService {
  private readonly logger = new Logger(TrafficFineService.name);
  private provider: TrafficFineProvider | null;

  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly configService: ConfigService,
    private readonly systemSettingsService: SystemSettingsService,
  ) {
    const apiUrl = this.configService.get<string>('TRAFFIC_FINE_API_URL')?.trim();
    // BE2-10: Không tự fallback sang MockTrafficFineAdapter khi thiếu URL để tránh sinh nợ giả trên DB thật.
    this.provider = apiUrl
      ? new HttpTrafficFineAdapter(apiUrl, this.configService.get<string>('TRAFFIC_FINE_API_KEY'))
      : null;
  }

  /** Cho phép thay nguồn tra cứu (dùng trong unit test). */
  setProvider(provider: TrafficFineProvider | null): void {
    this.provider = provider;
  }

  /**
   * Steps:
   * 1. Nếu chưa cấu hình TRAFFIC_FINE_API_URL -> bỏ qua và báo "chưa cấu hình" (không sinh nợ giả).
   * 2. Lấy danh sách biển số xe đang khai thác (hoặc 1 biển số cụ thể).
   * 3. Gọi nguồn phạt nguội lấy danh sách vi phạm.
   * 4. Đối chiếu violated_at nằm trong [actual_pickup_at, actual_return_at] của rental_agreement_items.
   * 5. Chống trùng theo provider_violation_id hoặc (xe của hợp đồng + phút vi phạm).
   * 6. Vi phạm chưa có số tiền phạt: không tạo nợ, báo lại để nhân viên nhập tay.
   * 7. Tạo receivable_debts TRAFFIC_FINE gồm tiền phạt và phí xử lý, hạn trả theo cấu hình, kèm evidence_url.
   */
  async scanAndSyncTrafficFines(licensePlate?: string): Promise<TrafficFineScanResult> {
    if (!this.provider) {
      const message = 'Chưa cấu hình nguồn tra cứu phạt nguội (TRAFFIC_FINE_API_URL)';
      this.logger.warn(`[Traffic Fine] ${message} — bỏ qua quét.`);
      return {
        scannedVehicles: 0,
        violationsFound: 0,
        debtsCreated: 0,
        configured: false,
        message,
      };
    }

    const client = this.supabaseService.getClient();

    let vehicleQuery = client.from('vehicles').select('vehicle_id, license_plate');
    vehicleQuery = licensePlate
      ? vehicleQuery.eq('license_plate', licensePlate)
      : vehicleQuery.neq('status', 'DECOMMISSIONED');

    const { data: vehicles, error } = await vehicleQuery;
    if (error) {
      throw new BadRequestException(`Không thể tải danh sách xe: ${error.message}`);
    }

    const vehicleByPlate = new Map<string, string>(
      (vehicles || []).map((v: any) => [v.license_plate, v.vehicle_id]),
    );
    const result: TrafficFineScanResult = {
      scannedVehicles: vehicleByPlate.size,
      violationsFound: 0,
      debtsCreated: 0,
    };
    if (vehicleByPlate.size === 0) {
      return result;
    }

    const settings = await this.systemSettingsService.get();
    const violations = await this.provider.fetchViolations([...vehicleByPlate.keys()]);
    result.violationsFound = violations.length;
    const missingAmount: string[] = [];

    for (const violation of violations) {
      const vehicleId = vehicleByPlate.get(violation.license_plate);
      if (!vehicleId) continue;

      try {
        const outcome = await this.syncViolation(vehicleId, violation, settings);
        if (outcome === 'CREATED') result.debtsCreated++;
        if (typeof outcome === 'object') {
          const time = new Date(violation.violated_at).toLocaleString('vi-VN', {
            timeZone: 'Asia/Ho_Chi_Minh',
            hour: '2-digit',
            minute: '2-digit',
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
          });
          missingAmount.push(
            `${violation.license_plate} lúc ${time}, hợp đồng #${outcome.unpricedAgreementId.slice(0, 8).toUpperCase()}, mã ${violation.violation_code}`,
          );
        }
      } catch (err: any) {
        this.logger.error(`[Traffic Fine] ${violation.violation_code}: ${err.message}`);
      }
    }

    if (missingAmount.length > 0) {
      result.missingAmount = missingAmount.length;
      result.message = `Nguồn chưa trả số tiền phạt của ${missingAmount.length} vi phạm, cần nhập công nợ bằng tay kèm mã vi phạm: ${missingAmount.join('; ')}`;
      this.logger.warn(`[Traffic Fine] ${result.message}`);
    }
    this.logger.log(
      `[Traffic Fine] scanned=${result.scannedVehicles} found=${result.violationsFound} created=${result.debtsCreated}`,
    );
    return result;
  }

  /** [BE1-24] Đọc lịch sử đổi xe; bảng chưa có (chưa chạy migration 019) thì trả danh sách rỗng. */
  private async loadVehicleHistory(filter: { vehicle_id?: string; item_id?: string }): Promise<any[]> {
    try {
      let query: any = this.supabaseService
        .getClient()
        .from('rental_item_vehicle_history')
        .select('item_id, agreement_id, vehicle_id, started_at, ended_at, agreement:rental_agreements(customer_id)');
      for (const [col, val] of Object.entries(filter)) {
        if (val) query = query.eq(col, val);
      }
      const { data, error } = await query;
      if (error || !Array.isArray(data)) return [];
      return data;
    } catch {
      return [];
    }
  }

  /**
   * SKIPPED: vi phạm ngoài giờ thuê hoặc đã ghi nợ từ trước (kể cả nhập tay).
   * `unpricedAgreementId`: vi phạm thuộc hợp đồng này nhưng nguồn không trả số tiền, nên chưa ghi nợ.
   */
  private async syncViolation(
    vehicleId: string,
    violation: TrafficViolation,
    settings: Pick<SystemSettings, 'debt_due_days' | 'traffic_fine_processing_fee'>,
  ): Promise<'CREATED' | 'SKIPPED' | { unpricedAgreementId: string }> {
    const client = this.supabaseService.getClient();
    const violatedTime = new Date(violation.violated_at).getTime();
    if (Number.isNaN(violatedTime)) {
      throw new Error(`Invalid violated_at: ${violation.violated_at}`);
    }
    const violatedAt = new Date(violatedTime).toISOString();

    // 1. Tìm lượt thuê có thời gian thực tế bao trùm thời điểm vi phạm
    const { data: items } = await client
      .from('rental_agreement_items')
      .select('item_id, agreement_id, actual_pickup_at, actual_return_at, agreement:rental_agreements(customer_id)')
      .eq('vehicle_id', vehicleId)
      .lte('actual_pickup_at', violatedAt);

    // [BE1-24] Lịch sử đổi xe (migration 019): xe này có thể đã được khách giữ rồi đổi giữa
    // chuyến, khi đó hạng mục đã trỏ sang xe khác. Bảng chưa có thì coi như không có lịch sử.
    const history = await this.loadVehicleHistory({ vehicle_id: vehicleId });
    const historySegment = history.find(
      (h: any) =>
        new Date(h.started_at).getTime() <= violatedTime && new Date(h.ended_at).getTime() >= violatedTime,
    );

    // So sánh theo thời gian (Supabase trả timestamptz dạng +00:00, không so chuỗi được)
    let rental: any = historySegment
      ? { item_id: historySegment.item_id, agreement_id: historySegment.agreement_id, agreement: historySegment.agreement }
      : (items || []).find(
          (i: any) =>
            i.actual_pickup_at &&
            new Date(i.actual_pickup_at).getTime() <= violatedTime &&
            (!i.actual_return_at || new Date(i.actual_return_at).getTime() >= violatedTime),
        );
    if (rental && !historySegment) {
      // Xe hiện tại của hạng mục chỉ thuộc về khách từ lần đổi xe gần nhất
      const itemHistory = await this.loadVehicleHistory({ item_id: rental.item_id });
      const currentSince = itemHistory.reduce(
        (max: number, h: any) => Math.max(max, new Date(h.ended_at).getTime() || 0),
        0,
      );
      if (currentSince > violatedTime) rental = undefined;
    }
    const customerId = rental?.agreement?.customer_id;
    if (!rental || !customerId) {
      return 'SKIPPED'; // Vi phạm ngoài thời gian thuê -> trách nhiệm của công ty, không sinh nợ khách
    }

    // 2. Chống trùng: theo mã vi phạm của nguồn, hoặc cùng xe + cùng phút vi phạm
    const { count: byCode } = await client
      .from('receivable_debts')
      .select('debt_id', { count: 'exact', head: true })
      .eq('provider_violation_id', violation.violation_code);
    if ((byCode || 0) > 0) return 'SKIPPED';

    if (await isFineRecorded(client, rental.agreement_id, rental.item_id, violatedAt)) return 'SKIPPED';
    if (!(violation.fine_amount > 0)) return { unpricedAgreementId: rental.agreement_id };

    // 3. Sinh công nợ TRAFFIC_FINE
    const { amount, description } = withProcessingFee(
      violation.fine_amount,
      settings.traffic_fine_processing_fee,
      `Phạt nguội ${violation.license_plate} lúc ${violatedAt}${violation.location ? ` tại ${violation.location}` : ''}`,
    );

    const { error } = await client.from('receivable_debts').insert({
      customer_id: customerId,
      agreement_id: rental.agreement_id,
      item_id: rental.item_id,
      debt_type: 'TRAFFIC_FINE',
      amount,
      due_date: debtDueDate(new Date(), settings.debt_due_days),
      description,
      evidence_url: violation.evidence_url || null,
      provider_violation_id: violation.violation_code,
      violated_at: violatedAt,
      status: 'UNPAID',
      source: 'RULE',
    });
    if (error) {
      throw new Error(error.message);
    }

    // BE2-16: Khách phát sinh nợ phạt nguội UNPAID -> đánh dấu hạn chế ngay
    const customersTable = client.from('customers') as any;
    if (customersTable && typeof customersTable.update === 'function') {
      await customersTable
        .update({ is_restricted: true, updated_at: new Date().toISOString() })
        .eq('customer_id', customerId);
    }
    void publishChange(client, [
      { table: 'receivable_debts', values: { customer_id: customerId, agreement_id: rental.agreement_id } },
      { table: 'customers', values: { customer_id: customerId } },
    ]);
    return 'CREATED';
  }
}
