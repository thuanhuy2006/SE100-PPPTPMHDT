import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  InternalServerErrorException,
  Optional,
} from '@nestjs/common';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { throwIfDuplicate } from '../../core/supabase/duplicate-error';
import { StorageService, SignedUploadUrlResult } from '../../core/supabase/storage.service';
import { pgrstQuote } from '../../core/supabase/postgrest-filter';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';
import {
  isKycComplete,
  validateCustomerLegalAndLicenseEligibility,
} from '../rental-agreements/rental-domain.engine';
import { publishChange } from '../../core/realtime/realtime-hub';

const KYC_IMAGE_FIELDS = [
  'id_front_image_url',
  'id_back_image_url',
  'license_image_url',
] as const;

const KYC_DOC_FIELDS = [
  'id_type',
  'id_number',
  'id_expiry_date',
  'id_front_image_url',
  'id_back_image_url',
  'date_of_birth',
  'license_number',
  'license_class',
  'license_issue_date',
  'license_expiry_date',
  'license_image_url',
] as const;

@Injectable()
export class CustomersService {
  constructor(
    private supabaseService: SupabaseService,
    @Optional() private storageService?: StorageService,
  ) {}

  async findAll(search?: string): Promise<any[]> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new InternalServerErrorException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    let query = client.from('customers').select('*');

    if (search) {
      const pattern = pgrstQuote(`%${search}%`);
      query = query.or(`full_name.ilike.${pattern},phone.ilike.${pattern},id_number.ilike.${pattern}`);
    }

    const { data, error } = await query.order('created_at', { ascending: false });
    if (error) {
      throw new InternalServerErrorException(
        `Không thể lấy danh sách khách hàng: ${error.message}`,
      );
    }
    return data || [];
  }

  private assertCustomerAccess(customerId: string, callerUser?: any): void {
    const ownCustomerId = callerUser?.profile?.id ?? callerUser?.profile?.customer_id;
    if (callerUser?.role === 'CUSTOMER' && (!ownCustomerId || ownCustomerId !== customerId)) {
      throw new ForbiddenException('Bạn chỉ có quyền truy cập hồ sơ của chính mình');
    }
  }

  async findOne(customerId: string, callerUser?: any): Promise<any> {
    this.assertCustomerAccess(customerId, callerUser);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new NotFoundException(`Không tìm thấy khách hàng ${customerId}`);
    }

    const { data, error } = await client
      .from('customers')
      .select('*, receivable_debts(*)')
      .eq('customer_id', customerId)
      .single();

    if (error || !data) {
      throw new NotFoundException(`Không tìm thấy khách hàng ${customerId}`);
    }

    return data;
  }

  async findByUserId(userId: string): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const { data, error } = await client
          .from('customers')
          .select('*')
          .eq('user_id', userId)
          .maybeSingle();

        if (!error && data) return data;
      }
    } catch {
      // Lỗi truy vấn coi như chưa có hồ sơ khách
    }

    return null;
  }

  private originalVerifiedError(): BadRequestException {
    return new BadRequestException(
      'Chỉ đặt được ORIGINAL_VERIFIED qua chức năng đối chiếu bản gốc (verify-original)',
    );
  }

  async create(dto: CreateCustomerDto): Promise<any> {
    if (dto.kyc_status === 'ORIGINAL_VERIFIED') throw this.originalVerifiedError();

    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const insertPayload: Record<string, any> = {
      full_name: dto.full_name,
      phone: dto.phone,
      email: dto.email ?? null,
      address: dto.address ?? null,
      id_type: dto.id_type || 'CCCD',
      id_number: dto.id_number ?? null,
      id_expiry_date: dto.id_expiry_date ?? null,
      id_front_image_url: dto.id_front_image_url ?? null,
      id_back_image_url: dto.id_back_image_url ?? null,
      license_number: dto.license_number ?? null,
      license_image_url: dto.license_image_url ?? null,
      date_of_birth: dto.date_of_birth ?? null,
      nationality: dto.nationality ?? 'VN',
      license_issue_date: dto.license_issue_date ?? null,
      license_expiry_date: dto.license_expiry_date ?? null,
      is_restricted: false,
    };
    if (dto.user_id) insertPayload.user_id = dto.user_id;
    if (dto.license_class) insertPayload.license_class = dto.license_class;
    if (dto.kyc_status) insertPayload.kyc_status = dto.kyc_status;

    const { data, error } = await client
      .from('customers')
      .insert([insertPayload])
      .select()
      .single();

    if (error || !data) {
      throwIfDuplicate(error);
      throw new BadRequestException(`Không thể tạo hồ sơ khách hàng: ${error?.message || 'Lỗi không xác định'}`);
    }
    void publishChange(client, [{ table: 'customers', values: data }]);

    return data;
  }

  private normalizeOwnedKycPath(
    rawPath: string | null | undefined,
    customer: { customer_id?: string | null; user_id?: string | null },
  ): string | null {
    if (!rawPath || !rawPath.trim()) return null;
    const cleaned = rawPath.trim().replace(/^\/+/, '');
    if (!cleaned || cleaned.includes('..') || cleaned.includes('\\')) {
      return null;
    }
    if (/^(https?:\/\/|data:)/i.test(cleaned)) {
      return null;
    }
    const allowedPrefixes = [customer.user_id, customer.customer_id]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => `${v.trim()}/`);

    // Tên tệp chỉ gồm chữ, số, '.', '_', '-': storage-js ghép thẳng path vào URL nên ký tự mã hóa
    // như %2e%2e sẽ được chuẩn hóa thành '..' và trỏ sang thư mục của khách khác.
    const matched = allowedPrefixes.some(
      (prefix) =>
        cleaned.startsWith(prefix) && /^[A-Za-z0-9._-]+$/.test(cleaned.slice(prefix.length)),
    );
    return matched ? cleaned : null;
  }

  /**
   * [BE3-11] Cấp signed view URL có thời hạn để nhân viên (hoặc chính khách hàng đó) xem ảnh KYC.
   * Khách hàng khác sẽ bị chặn 403 bởi assertCustomerAccess.
   * Chỉ ký các đường dẫn thuộc thư mục của chính khách hàng đó (user_id/ hoặc customer_id/).
   */
  async getKycDocumentUrls(
    customerId: string,
    callerUser?: any,
    expiresInSeconds = 300,
  ): Promise<{
    customer_id: string;
    expires_in: number;
    id_front_url: string | null;
    id_back_url: string | null;
    license_url: string | null;
  }> {
    const customer = await this.findOne(customerId, callerUser);
    if (!this.storageService) {
      throw new InternalServerErrorException('Dịch vụ lưu trữ Supabase Storage chưa được khởi tạo');
    }

    const ttl = Math.max(60, Math.min(3600, Math.floor(expiresInSeconds || 300)));
    const safeFront = this.normalizeOwnedKycPath(customer.id_front_image_url, customer);
    const safeBack = this.normalizeOwnedKycPath(customer.id_back_image_url, customer);
    const safeLicense = this.normalizeOwnedKycPath(customer.license_image_url, customer);

    const [idFrontUrl, idBackUrl, licenseUrl] = await Promise.all([
      safeFront ? this.storageService.createSignedViewUrl('kyc-documents', safeFront, ttl) : null,
      safeBack ? this.storageService.createSignedViewUrl('kyc-documents', safeBack, ttl) : null,
      safeLicense ? this.storageService.createSignedViewUrl('kyc-documents', safeLicense, ttl) : null,
    ]);

    return {
      customer_id: customer.customer_id,
      expires_in: ttl,
      id_front_url: idFrontUrl,
      id_back_url: idBackUrl,
      license_url: licenseUrl,
    };
  }

  /**
   * [BE3-11] Cấp signed upload URL cho ảnh giấy tờ KYC trong bucket private `kyc-documents`.
   */
  async createKycUploadUrl(
    customerId: string,
    documentSide: 'id_front' | 'id_back' | 'license',
    fileExt = 'jpg',
    callerUser?: any,
  ): Promise<SignedUploadUrlResult> {
    if (!['id_front', 'id_back', 'license'].includes(documentSide)) {
      throw new BadRequestException(
        'document_side phải là một trong các giá trị: id_front, id_back, license',
      );
    }
    const customer = await this.findOne(customerId, callerUser);
    if (!this.storageService) {
      throw new InternalServerErrorException('Dịch vụ lưu trữ Supabase Storage chưa được khởi tạo');
    }

    const safeExt = (fileExt || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg';
    const ownerFolder = customer.user_id || customer.customer_id;
    const objectPath = `${ownerFolder}/${documentSide}-${Date.now()}.${safeExt}`;
    return this.storageService.createSignedUploadUrl('kyc-documents', objectPath);
  }

  async update(customerId: string, dto: UpdateCustomerDto, callerUser?: any): Promise<any> {
    this.assertCustomerAccess(customerId, callerUser);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const updatePayload: Record<string, any> = { ...dto };
    const hasKycImageUpdate = KYC_IMAGE_FIELDS.some(
      (f) => f in dto && (dto as any)[f] !== undefined && (dto as any)[f] !== null && String((dto as any)[f]).trim() !== '',
    );
    const isCustomerCaller = Boolean(callerUser && callerUser.role === 'CUSTOMER');
    const wantsOriginalVerified = dto.kyc_status === 'ORIGINAL_VERIFIED';
    const existing =
      hasKycImageUpdate || isCustomerCaller || wantsOriginalVerified
        ? await this.findOne(customerId)
        : null;

    // [BE3-21] Form sửa hồ sơ gửi lại trạng thái cũ thì cho qua; nâng lên ORIGINAL_VERIFIED phải qua verify-original
    if (!isCustomerCaller && wantsOriginalVerified && existing?.kyc_status !== 'ORIGINAL_VERIFIED') {
      throw this.originalVerifiedError();
    }

    // [BE3-11] Chỉ nhận đường dẫn ảnh KYC nằm trong thư mục của chính khách hàng đó (user_id/ hoặc customer_id/)
    if (hasKycImageUpdate && existing) {
      for (const field of KYC_IMAGE_FIELDS) {
        const rawVal = (dto as any)[field];
        if (rawVal === undefined || rawVal === null || String(rawVal).trim() === '') continue;
        const normalized = this.normalizeOwnedKycPath(String(rawVal), existing);
        if (!normalized) {
          throw new BadRequestException(
            'Đường dẫn ảnh giấy tờ KYC phải thuộc thư mục của chính khách hàng',
          );
        }
        updatePayload[field] = normalized;
      }
    }

    // Chỉ ADMIN được gắn hồ sơ khách sang tài khoản đăng nhập khác (user_id)
    if (callerUser?.role !== 'ADMIN') {
      delete updatePayload.user_id;
    }

    // Khách không được tự mở khóa, tự duyệt KYC hay gắn hồ sơ sang tài khoản khác
    if (isCustomerCaller && existing) {
      delete updatePayload.is_restricted;
      delete updatePayload.kyc_status;
      delete updatePayload.user_id;
      // Khách tự khai: đủ giấy tờ -> PRE_VERIFIED, thiếu -> PENDING. Giữ ORIGINAL_VERIFIED nếu không đổi giấy tờ.
      const docChanged = KYC_DOC_FIELDS.some(
        (f) => f in dto && (dto as any)[f] !== undefined && (dto as any)[f] !== existing[f],
      );
      if (existing.kyc_status !== 'ORIGINAL_VERIFIED' || docChanged) {
        updatePayload.kyc_status = isKycComplete({ ...existing, ...dto }) ? 'PRE_VERIFIED' : 'PENDING';
      }
    }
    updatePayload.updated_at = new Date().toISOString();

    const { data, error } = await client
      .from('customers')
      .update(updatePayload)
      .eq('customer_id', customerId)
      .select()
      .single();

    if (error || !data) {
      throwIfDuplicate(error);
      throw new BadRequestException(`Không thể cập nhật hồ sơ khách hàng: ${error?.message || 'Lỗi không xác định'}`);
    }
    void publishChange(client, [{ table: 'customers', values: data }]);

    return data;
  }

  async verifyOriginal(customerId: string): Promise<any> {
    const existing = await this.findOne(customerId);
    if (!existing.id_number) {
      throw new BadRequestException(
        'Hồ sơ khách hàng thiếu số CCCD/Hộ chiếu, chưa thể xác minh bản gốc',
      );
    }

    const client = this.supabaseService.getClient();
    const { data, error } = await client
      .from('customers')
      .update({
        kyc_status: 'ORIGINAL_VERIFIED',
        updated_at: new Date().toISOString(),
      })
      .eq('customer_id', customerId)
      .select()
      .single();

    if (error || !data) {
      throw new BadRequestException(
        `Không thể xác minh bản gốc khách hàng: ${error?.message || 'Lỗi không xác định'}`,
      );
    }
    void publishChange(client, [{ table: 'customers', values: data }]);

    return data;
  }

  async remove(customerId: string): Promise<{ success: boolean; message: string }> {
    await this.findOne(customerId);
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const { data: agreements } = await client
      .from('rental_agreements')
      .select('agreement_id')
      .eq('customer_id', customerId)
      .limit(1);

    if (agreements && agreements.length > 0) {
      throw new ConflictException(
        'Không thể xóa khách hàng đã phát sinh hợp đồng thuê xe trong hệ thống',
      );
    }

    const { data: unpaidDebts } = await client
      .from('receivable_debts')
      .select('debt_id')
      .eq('customer_id', customerId)
      .in('status', ['UNPAID', 'OVERDUE'])
      .limit(1);

    if (unpaidDebts && unpaidDebts.length > 0) {
      throw new ConflictException(
        'Không thể xóa khách hàng đang có công nợ chưa thanh toán (UNPAID/OVERDUE)',
      );
    }

    const { error } = await client.from('customers').delete().eq('customer_id', customerId);
    if (error) {
      throw new BadRequestException(`Không thể xóa khách hàng: ${error.message}`);
    }
    void publishChange(client, [{ table: 'customers', values: { customer_id: customerId } }]);

    return {
      success: true,
      message: `Hồ sơ khách hàng '${customerId}' đã được xóa thành công`,
    };
  }

  /**
   * [BE3-25] Dùng chung validateCustomerLegalAndLicenseEligibility với lúc đặt xe để hai nơi cho cùng kết quả.
   * Không truyền `trip` thì xét hồ sơ tại thời điểm hiện tại, chưa xét phân khối theo dòng xe.
   */
  async checkEligibility(
    customerId: string,
    callerUser?: any,
    trip: { pickupAt?: string; returnAt?: string; modelIds?: string[]; models?: any[] } = {},
  ): Promise<{ eligible: boolean; reason?: string; debts?: any[] }> {
    this.assertCustomerAccess(customerId, callerUser);
    try {
      const client = this.supabaseService.getClient();
      if (!client) {
        return { eligible: false, reason: 'Kết nối CSDL chưa sẵn sàng' };
      }

      const { data: customer, error: custError } = await client
        .from('customers')
        .select('*, receivable_debts(*)')
        .eq('customer_id', customerId)
        .single();

      if (custError || !customer) {
        return { eligible: false, reason: 'Không tìm thấy hồ sơ khách hàng' };
      }

      let models = trip.models ?? [];
      if (!trip.models && trip.modelIds?.length) {
        const { data, error } = await client
          .from('vehicle_models')
          .select('model_id, model_name, displacement, vehicle_type')
          .in('model_id', trip.modelIds);
        if (error) throw error;
        models = data || [];
      }

      const unpaidDebts = (customer.receivable_debts || []).filter(
        (d: any) => d.status === 'UNPAID' || d.status === 'OVERDUE',
      );
      const pickupAt = trip.pickupAt ?? new Date().toISOString();
      const result = validateCustomerLegalAndLicenseEligibility({
        customer,
        unpaidDebts,
        models,
        pickupAt,
        returnAt: trip.returnAt ?? pickupAt,
      });

      return unpaidDebts.length > 0 ? { ...result, debts: unpaidDebts } : result;
    } catch {
      return { eligible: false, reason: 'Lỗi truy vấn CSDL Supabase' };
    }
  }

  /**
   * [CUSTOMER-04] Validate customer age and driver license class against motorcycle displacement (UTC-01 to UTC-06)
   */
  validateLicenseEligibility(
    customerAge: number,
    licenseClass: 'A1' | 'A',
    displacementCc: number,
  ): { eligible: boolean; reasons: string[] } {
    if (customerAge < 18) {
      throw new BadRequestException('Khách hàng phải đủ 18 tuổi');
    }
    if (licenseClass === 'A1' && displacementCc > 125) {
      throw new BadRequestException(
        'GPLX hạng A1 chỉ được lái xe tối đa 125cc; xe trên 125cc cần GPLX hạng A',
      );
    }
    return { eligible: true, reasons: [] };
  }
}
