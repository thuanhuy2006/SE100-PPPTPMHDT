import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient } from '@supabase/supabase-js';
import { SupabaseService } from '../supabase/supabase.service';
import { pgrstQuote } from '../supabase/postgrest-filter';
import { isSupabaseConnectionError } from './supabase-error.helper';
import { LoginDto } from './dto/login.dto';
import { RegisterCustomerDto } from './dto/register.dto';
import { OtpService } from './otp.service';
import { ResetPasswordDto, VerifyOtpDto } from './dto/otp.dto';
import { publishChange } from '../realtime/realtime-hub';

export interface AuthUser {
  id: string;
  fullName: string;
  email: string;
  phone: string;
  role: 'ADMIN' | 'MANAGER' | 'STAFF' | 'CUSTOMER';
  type: 'STAFF' | 'CUSTOMER';
  branchId?: string | null;
  idNumber?: string;
  licenseClass?: string;
  licenseNumber?: string;
  address?: string;
}

/**
 * ============================================================================
 * AUTH SERVICE (PRODUCTION-READY - SUPABASE CLOUD AUTH ONLY)
 * ============================================================================
 * Quy chuẩn bảo mật:
 * 1. 100% tài khoản xác thực trực tiếp qua Supabase Cloud Authentication.
 * 2. Đã xóa bỏ hoàn toàn Seed Data, Mock JWT và các cửa sau (Backdoors).
 * 3. Hỗ trợ đăng nhập linh hoạt bằng Email hoặc Số điện thoại.
 * 4. Tách biệt Auth Client độc lập, chống nhiễm bẩn phiên (Session Pollution).
 * ============================================================================
 */
@Injectable()
export class AuthService {
  constructor(
    private supabaseService: SupabaseService,
    private configService: ConfigService,
    private otpService: OtpService,
  ) {}

  /**
   * Gửi mã OTP xác thực email trước khi đăng ký (email chưa có tài khoản khách hàng)
   */
  async sendRegisterOtp(email: string): Promise<{ message: string }> {
    const { data: existing, error } = await this.supabaseService
      .getClient()
      .from('customers')
      .select('customer_id')
      .eq('email', email)
      .limit(1);
    if (error) {
      throw new BadRequestException(`Không kiểm tra được tài khoản trùng: ${error.message}`);
    }
    if (existing?.length) {
      throw new ConflictException('Email này đã được đăng ký trong hệ thống');
    }
    await this.otpService.send(email, 'REGISTER');
    return { message: 'Đã gửi mã OTP tới email của bạn' };
  }

  /**
   * Đăng nhập người dùng bằng Email/Số điện thoại và Mật khẩu (100% Supabase Auth)
   */
  async login(
    dto: LoginDto,
  ): Promise<{ access_token: string; refresh_token: string; user: AuthUser }> {
    const ident = dto.identifier.trim();
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new ServiceUnavailableException('Dịch vụ xác thực CSDL chưa sẵn sàng');
    }

    // 1. Tra cứu email tương ứng nếu người dùng nhập số điện thoại
    let loginEmail = ident;
    if (!ident.includes('@')) {
      try {
        const { data: custByPhone, error: custErr } = await client
          .from('customers')
          .select('email')
          .eq('phone', ident)
          .maybeSingle();

        if (custErr && isSupabaseConnectionError(custErr)) {
          throw new ServiceUnavailableException(
            'Không thể kết nối dịch vụ xác thực Supabase, vui lòng thử lại sau',
          );
        }

        if (custByPhone?.email) {
          loginEmail = custByPhone.email;
        } else {
          const { data: staffByPhone, error: staffErr } = await client
            .from('staffs')
            .select('email')
            .eq('phone', ident)
            .maybeSingle();
          if (staffErr && isSupabaseConnectionError(staffErr)) {
            throw new ServiceUnavailableException(
              'Không thể kết nối dịch vụ xác thực Supabase, vui lòng thử lại sau',
            );
          }
          if (staffByPhone?.email) loginEmail = staffByPhone.email;
        }
      } catch (e) {
        if (e instanceof ServiceUnavailableException) throw e;
        if (isSupabaseConnectionError(e)) {
          throw new ServiceUnavailableException(
            'Không thể kết nối dịch vụ xác thực Supabase, vui lòng thử lại sau',
          );
        }
        console.warn('Lỗi tra cứu email từ SĐT trên Supabase:', e);
      }
    }

    // 2. Xác thực tài khoản với Supabase Auth qua client độc lập
    const rawUrl = this.configService.get<string>('SUPABASE_URL');
    const rawKey = this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    const authClient =
      rawUrl && rawKey
        ? createClient(rawUrl, rawKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          })
        : client;

    let authData: any;
    let authError: any;
    try {
      const res = await authClient.auth.signInWithPassword({
        email: loginEmail,
        password: dto.password,
      });
      authData = res.data;
      authError = res.error;
    } catch (e) {
      if (isSupabaseConnectionError(e)) {
        throw new ServiceUnavailableException(
          'Không thể kết nối dịch vụ xác thực Supabase, vui lòng thử lại sau',
        );
      }
      throw new UnauthorizedException('Tài khoản hoặc mật khẩu không chính xác');
    }

    if (authError && isSupabaseConnectionError(authError)) {
      throw new ServiceUnavailableException(
        'Không thể kết nối dịch vụ xác thực Supabase, vui lòng thử lại sau',
      );
    }

    if (authError || !authData?.user || !authData?.session) {
      // Không trả nguyên văn lỗi Supabase (vd. "Email not confirmed") để không lộ tài khoản nào tồn tại
      if (authError?.message) console.warn('[AuthService.login] Supabase auth error:', authError.message);
      throw new UnauthorizedException('Tài khoản hoặc mật khẩu không chính xác');
    }

    const authUser = authData.user;

    // 3. Lấy thông tin Profile nhân sự / khách hàng từ Database (không lấy role từ user_metadata)
    let userProfile: AuthUser;
    try {
      const profileRes = await this.getCurrentUserProfile(authUser.id);
      userProfile = profileRes.profile;
    } catch (err) {
      if (err instanceof ServiceUnavailableException) throw err;
      throw new ForbiddenException(
        'Tài khoản chưa được liên kết hồ sơ khách hàng/nhân viên hoặc đã bị vô hiệu hóa',
      );
    }

    return {
      access_token: authData.session.access_token,
      refresh_token: authData.session.refresh_token || '',
      user: userProfile,
    };
  }

  /**
   * [BE3-13] Gia hạn phiên đăng nhập bằng refresh_token của Supabase Auth
   */
  async refreshSession(
    refreshToken: string,
  ): Promise<{ access_token: string; refresh_token: string; user: AuthUser }> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new ServiceUnavailableException('Dịch vụ xác thực CSDL chưa sẵn sàng');
    }

    const rawUrl = this.configService.get<string>('SUPABASE_URL');
    const rawKey = this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    const authClient =
      rawUrl && rawKey
        ? createClient(rawUrl, rawKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          })
        : client;

    let refreshData: any;
    let refreshError: any;
    try {
      const res = await authClient.auth.refreshSession({ refresh_token: refreshToken });
      refreshData = res.data;
      refreshError = res.error;
    } catch (e) {
      if (isSupabaseConnectionError(e)) {
        throw new ServiceUnavailableException(
          'Không thể kết nối dịch vụ xác thực Supabase, vui lòng thử lại sau',
        );
      }
      throw new UnauthorizedException('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại');
    }

    if (refreshError && isSupabaseConnectionError(refreshError)) {
      throw new ServiceUnavailableException(
        'Không thể kết nối dịch vụ xác thực Supabase, vui lòng thử lại sau',
      );
    }

    if (refreshError || !refreshData?.session || !refreshData?.user) {
      throw new UnauthorizedException('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại');
    }

    let profileRes: any;
    try {
      profileRes = await this.getCurrentUserProfile(refreshData.user.id);
    } catch (err) {
      if (err instanceof ServiceUnavailableException) throw err;
      throw new ForbiddenException(
        'Tài khoản chưa được liên kết hồ sơ khách hàng/nhân viên hoặc đã bị vô hiệu hóa',
      );
    }

    return {
      access_token: refreshData.session.access_token,
      refresh_token: refreshData.session.refresh_token || '',
      user: profileRes.profile,
    };
  }

  /**
   * Đăng ký tài khoản Khách hàng mới trực tiếp trên Supabase Auth & Database
   */
  async registerCustomer(
    dto: RegisterCustomerDto,
  ): Promise<{ access_token: string; refresh_token: string; user: AuthUser; message: string }> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new BadRequestException('Kết nối CSDL Supabase chưa sẵn sàng');
    }

    const cleanEmail = dto.email.trim().toLowerCase();
    const cleanPhone = dto.phone.trim();

    // 1. Kiểm tra trùng lặp trên bảng customers (giá trị được quote, không ghép thẳng vào filter)
    const { data: existingCust, error: existingErr } = await client
      .from('customers')
      .select('customer_id')
      .or(`phone.eq.${pgrstQuote(cleanPhone)},email.eq.${pgrstQuote(cleanEmail)}`)
      .limit(1);

    if (existingErr) {
      throw new BadRequestException(`Không kiểm tra được tài khoản trùng: ${existingErr.message}`);
    }
    if (existingCust && existingCust.length > 0) {
      throw new ConflictException('Số điện thoại hoặc Email này đã được đăng ký trong hệ thống');
    }

    // 1b. Xác thực email bằng mã OTP (mã chỉ dùng được 1 lần)
    await this.otpService.verify(cleanEmail, 'REGISTER', dto.otpCode);

    // 2. Tạo tài khoản người dùng trên Supabase Authentication
    const { data: authResult, error: authCreateError } = await client.auth.admin.createUser({
      email: cleanEmail,
      password: dto.password,
      email_confirm: true,
      user_metadata: {
        full_name: dto.fullName.trim(),
        phone: cleanPhone,
      },
    });

    if (authCreateError || !authResult.user) {
      throw new BadRequestException(
        authCreateError?.message || 'Không thể tạo tài khoản trên dịch vụ Supabase Auth',
      );
    }

    const authUserId = authResult.user.id;

    // 3. Tạo bản ghi hồ sơ khách hàng trong bảng customers (BE3-10: không tự điền CCCD/GPLX giả)
    const cleanIdNumber = dto.idNumber?.trim() || null;
    const cleanLicenseNumber = dto.licenseNumber?.trim() || null;
    const customerInsertPayload: Record<string, any> = {
      user_id: authUserId,
      full_name: dto.fullName.trim(),
      phone: cleanPhone,
      email: cleanEmail,
      address: dto.address?.trim() || null,
      id_type: 'CCCD',
      id_number: cleanIdNumber,
      license_number: cleanLicenseNumber,
      kyc_status: 'PENDING', // DB mặc định PRE_VERIFIED; tài khoản mới chưa nộp giấy tờ
      is_restricted: false,
    };
    if (dto.licenseClass) {
      customerInsertPayload.license_class = dto.licenseClass;
    }

    const { data: customerRecord, error: insertError } = await client
      .from('customers')
      .insert(customerInsertPayload)
      .select()
      .single();

    if (insertError) {
      // Rollback auth user nếu insert customer thất bại
      await client.auth.admin.deleteUser(authUserId);
      throw new BadRequestException(`Lỗi lưu hồ sơ khách hàng: ${insertError.message}`);
    }
    void publishChange(client, [{ table: 'customers', values: customerRecord }]);

    // 4. Đăng nhập tự động để lấy token JWT thật từ Supabase
    const rawUrl = this.configService.get<string>('SUPABASE_URL');
    const rawKey = this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    const authClient =
      rawUrl && rawKey
        ? createClient(rawUrl, rawKey, {
            auth: { autoRefreshToken: false, persistSession: false },
          })
        : client;

    const { data: signInData } = await authClient.auth.signInWithPassword({
      email: cleanEmail,
      password: dto.password,
    });

    const userProfile: AuthUser = {
      id: customerRecord.customer_id,
      fullName: customerRecord.full_name,
      email: customerRecord.email,
      phone: customerRecord.phone,
      role: 'CUSTOMER',
      type: 'CUSTOMER',
      idNumber: customerRecord.id_number,
      // CSDL mặc định license_class = 'A1', nên chỉ trả hạng khi khách đã có số bằng lái
      licenseClass: customerRecord.license_number ? customerRecord.license_class : undefined,
      licenseNumber: customerRecord.license_number,
      address: customerRecord.address,
    };

    return {
      message: 'Đăng ký tài khoản thành công',
      access_token: signInData?.session?.access_token || '',
      refresh_token: signInData?.session?.refresh_token || '',
      user: userProfile,
    };
  }

  /**
   * Quên mật khẩu: gửi OTP nếu email thuộc khách hàng hoặc nhân viên đang hoạt động (BE3-19).
   * Luôn trả cùng một thông báo để không lộ email nào đã đăng ký.
   */
  async forgotPassword(email: string): Promise<{ message: string }> {
    const message = 'Nếu email đã đăng ký, mã OTP đặt lại mật khẩu đã được gửi tới email này';
    const targetUserId = await this.findPasswordResetUserId(email);
    if (!targetUserId) return { message };
    try {
      await this.otpService.send(email, 'RESET_PASSWORD');
    } catch (e) {
      // Lỗi chờ 60 giây chỉ xảy ra với email có thật => nuốt để không lộ tài khoản
      if (!(e instanceof BadRequestException)) throw e;
    }
    return { message };
  }

  /**
   * Tìm tài khoản đăng nhập cần đặt lại mật khẩu theo email.
   * Email trong hồ sơ (customers.email, staffs.email) chỉ dùng để tìm ứng viên: tài khoản chỉ được chọn
   * khi email đăng nhập thật trên Supabase Auth trùng với email đó. Nếu không, nhân viên đổi email trong
   * hồ sơ khách sang hộp thư của mình là nhận được OTP và đặt lại mật khẩu tài khoản của khách.
   */
  private async findPasswordResetUserId(email: string): Promise<string | null> {
    const normalized = String(email || '').trim().toLowerCase();
    if (!normalized) return null;
    const client = this.supabaseService.getClient();

    const { data: customers } = await client
      .from('customers')
      .select('user_id')
      .eq('email', email)
      .limit(5);
    const { data: staffs } = await client
      .from('staffs')
      .select('user_id')
      .eq('email', email)
      .eq('status', 'ACTIVE')
      .limit(5);

    const candidateIds = [...(customers || []), ...(staffs || [])]
      .map((row: any) => row?.user_id)
      .filter((id: any, i: number, arr: any[]) => Boolean(id) && arr.indexOf(id) === i);

    for (const userId of candidateIds) {
      const { data, error } = await client.auth.admin.getUserById(userId);
      const authEmail = String(data?.user?.email || '').trim().toLowerCase();
      if (!error && authEmail && authEmail === normalized) return userId;
    }
    return null;
  }

  /**
   * Kiểm tra mã OTP quên mật khẩu (chưa tiêu mã) trước khi cho nhập mật khẩu mới
   */
  async verifyResetOtp(dto: VerifyOtpDto): Promise<{ message: string }> {
    await this.otpService.verify(dto.email, 'RESET_PASSWORD', dto.otpCode, false);
    return { message: 'Mã OTP hợp lệ' };
  }

  /**
   * Đặt lại mật khẩu bằng mã OTP gửi qua email (hỗ trợ cả khách hàng và nhân viên ACTIVE - BE3-19)
   */
  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    await this.otpService.verify(dto.email, 'RESET_PASSWORD', dto.otpCode);

    const client = this.supabaseService.getClient();
    const targetUserId = await this.findPasswordResetUserId(dto.email);

    if (!targetUserId) {
      throw new BadRequestException('Mã OTP không hợp lệ hoặc đã hết hạn, vui lòng gửi lại mã');
    }

    const { error } = await client.auth.admin.updateUserById(targetUserId, {
      password: dto.newPassword,
    });
    if (error) {
      throw new BadRequestException(`Không đặt lại được mật khẩu: ${error.message}`);
    }
    return { message: 'Đặt lại mật khẩu thành công, vui lòng đăng nhập lại' };
  }

  /**
   * Lấy chi tiết Profile của người dùng hiện tại từ Database
   */
  async getCurrentUserProfile(userId: string): Promise<any> {
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new ServiceUnavailableException('Không thể kết nối CSDL Supabase');
    }

    // 1. Kiểm tra bảng staffs (tra theo user_id hoặc staff_id)
    const { data: staff, error: staffErr } = await client
      .from('staffs')
      .select('*')
      .or(`user_id.eq.${userId},staff_id.eq.${userId}`)
      .maybeSingle();

    if (staffErr && isSupabaseConnectionError(staffErr)) {
      throw new ServiceUnavailableException(
        'Không thể kết nối CSDL Supabase, vui lòng thử lại sau',
      );
    }

    if (staff && staff.status === 'ACTIVE') {
      return {
        type: 'STAFF',
        role: staff.role,
        branch_id: staff.branch_id,
        profile: {
          id: staff.staff_id,
          userId: staff.user_id,
          fullName: staff.full_name,
          email: staff.email,
          phone: staff.phone,
          role: staff.role,
          type: 'STAFF',
          branchId: staff.branch_id,
        },
      };
    }

    // 2. Kiểm tra bảng customers (tra theo user_id hoặc customer_id)
    const { data: cust, error: custErr } = await client
      .from('customers')
      .select('*')
      .or(`user_id.eq.${userId},customer_id.eq.${userId}`)
      .maybeSingle();

    if (custErr && isSupabaseConnectionError(custErr)) {
      throw new ServiceUnavailableException(
        'Không thể kết nối CSDL Supabase, vui lòng thử lại sau',
      );
    }

    if (cust) {
      return {
        type: 'CUSTOMER',
        role: 'CUSTOMER',
        branch_id: null,
        profile: {
          id: cust.customer_id,
          userId: cust.user_id,
          fullName: cust.full_name,
          email: cust.email,
          phone: cust.phone,
          role: 'CUSTOMER',
          type: 'CUSTOMER',
          idNumber: cust.id_number,
          // CSDL mặc định license_class = 'A1', nên chỉ trả hạng khi khách đã có số bằng lái
          licenseClass: cust.license_number ? cust.license_class : undefined,
          licenseNumber: cust.license_number,
          address: cust.address,
        },
      };
    }

    throw new NotFoundException('Không tìm thấy thông tin người dùng trong CSDL');
  }
}
