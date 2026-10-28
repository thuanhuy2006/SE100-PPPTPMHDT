import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase/supabase.service';
import { LoginDto } from './dto/login.dto';
import { RegisterCustomerDto } from './dto/register.dto';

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
  password?: string;
}

export const SEED_AUTH_USERS: AuthUser[] = [
  {
    id: 'c0000000-0000-0000-0000-000000000001',
    fullName: 'Nguyễn Văn Thuận',
    email: 'thuan.nguyen@example.com',
    phone: '0987654321',
    role: 'CUSTOMER',
    type: 'CUSTOMER',
    idNumber: '079201000123',
    licenseClass: 'A1',
    licenseNumber: 'A1-8899123',
    address: 'Khu phố 6, Linh Trung, Thủ Đức, TP.HCM',
    password: '123456',
  },
  {
    id: 'c0000000-0000-0000-0000-000000000002',
    fullName: 'Lê Văn Trạng',
    email: 'trang.le@example.com',
    phone: '0912345678',
    role: 'CUSTOMER',
    type: 'CUSTOMER',
    idNumber: '001201000456',
    licenseClass: 'A',
    licenseNumber: 'A-7788456',
    address: 'Quận Cầu Giấy, Hà Nội',
    password: '123456',
  },
  {
    id: 's0000000-0000-0000-0000-000000000001',
    fullName: 'Trần Đình Sang',
    email: 'sang.tran@motogo.vn',
    phone: '0933445566',
    role: 'STAFF',
    type: 'STAFF',
    branchId: 'b0000000-0000-0000-0000-000000000001', // Chi nhánh Q1
    password: '123456',
  },
  {
    id: 's0000000-0000-0000-0000-000000000000',
    fullName: 'Quản Trị Viên Hệ Thống',
    email: 'admin@motogo.vn',
    phone: '0900000001',
    role: 'ADMIN',
    type: 'STAFF',
    password: 'admin123',
  },
];

@Injectable()
export class AuthService {
  private dynamicUsers: AuthUser[] = [];

  constructor(private supabaseService: SupabaseService) {}

  private getAllUsers(): AuthUser[] {
    return [...SEED_AUTH_USERS, ...this.dynamicUsers];
  }

  /**
   * Đăng nhập người dùng bằng Email/Số điện thoại và Mật khẩu.
   * Xử lý độc lập rõ ràng:
   * 1. So khớp Seed Users / Demo Accounts
   * 2. Nếu không có trong Seed, xác thực trực tiếp với Supabase Auth
   * 3. Phân biệt rõ lỗi sai mật khẩu vs lỗi dữ liệu hồ sơ
   */
  async login(dto: LoginDto): Promise<{ access_token: string; user: Omit<AuthUser, 'password'> }> {
    const ident = dto.identifier.trim();
    const identLower = ident.toLowerCase();
    const allUsers = this.getAllUsers();

    // 1. Kiểm tra tài khoản mẫu / seed cục bộ
    const localUser = allUsers.find(
      (u) => u.email.toLowerCase() === identLower || u.phone === ident,
    );

    if (localUser) {
      if (localUser.password && localUser.password !== dto.password) {
        throw new UnauthorizedException('Mật khẩu không chính xác');
      }

      const { password, ...safeUser } = localUser;
      return {
        access_token: `demo-jwt-${localUser.id}`,
        user: safeUser,
      };
    }

    // 2. Nếu không thuộc seed local, gọi xác thực Supabase Auth
    const client = this.supabaseService.getClient();
    if (!client) {
      throw new UnauthorizedException('Tài khoản hoặc mật khẩu không chính xác');
    }

    // Xác định email đăng nhập nếu người dùng nhập số điện thoại
    let loginEmail = ident;
    if (!ident.includes('@')) {
      try {
        const { data: custByPhone } = await client
          .from('customers')
          .select('email')
          .eq('phone', ident)
          .maybeSingle();

        if (custByPhone?.email) {
          loginEmail = custByPhone.email;
        } else {
          const { data: staffByPhone } = await client
            .from('staffs')
            .select('email')
            .eq('phone', ident)
            .maybeSingle();
          if (staffByPhone?.email) loginEmail = staffByPhone.email;
        }
      } catch (e) {
        console.warn('Lỗi tra cứu email từ SĐT trên Supabase:', e);
      }
    }

    // Gửi yêu cầu đăng nhập sang Supabase Auth
    const { data: authData, error: authError } = await client.auth.signInWithPassword({
      email: loginEmail,
      password: dto.password,
    });

    if (authError || !authData.user) {
      throw new UnauthorizedException(authError?.message || 'Tài khoản hoặc mật khẩu không chính xác');
    }

    const authUser = authData.user;

    // 3. Lấy thông tin Profile (không để lỗi thiếu dòng trong bảng làm hỏng đăng nhập)
    let userProfile: any;
    try {
      const profileRes = await this.getCurrentUserProfile(authUser.id);
      userProfile = profileRes.profile;
    } catch {
      // Nếu user được tạo trực tiếp trên Supabase Auth Dashboard (chưa có hàng trong bảng staffs/customers)
      const inferredRole = (
        authUser.user_metadata?.role ||
        authUser.app_metadata?.role ||
        (loginEmail.includes('admin') || loginEmail.includes('tester') ? 'ADMIN' : 'CUSTOMER')
      ).toUpperCase();

      const isStaff = ['ADMIN', 'MANAGER', 'STAFF'].includes(inferredRole);

      userProfile = {
        id: authUser.id,
        fullName:
          authUser.user_metadata?.full_name ||
          authUser.user_metadata?.name ||
          loginEmail.split('@')[0],
        email: authUser.email || loginEmail,
        phone: authUser.phone || authUser.user_metadata?.phone || '0900000000',
        role: inferredRole,
        type: isStaff ? 'STAFF' : 'CUSTOMER',
      };
    }

    return {
      access_token: authData.session?.access_token || `demo-jwt-${authUser.id}`,
      user: userProfile,
    };
  }

  /**
   * Đăng ký tài khoản Khách hàng mới
   */
  async registerCustomer(
    dto: RegisterCustomerDto,
  ): Promise<{ access_token: string; user: Omit<AuthUser, 'password'>; message: string }> {
    const allUsers = this.getAllUsers();
    const phoneExists = allUsers.some((u) => u.phone === dto.phone.trim());
    if (phoneExists) {
      throw new ConflictException('Số điện thoại này đã được đăng ký');
    }

    const emailExists = allUsers.some((u) => u.email.toLowerCase() === dto.email.trim().toLowerCase());
    if (emailExists) {
      throw new ConflictException('Địa chỉ Email này đã được đăng ký');
    }

    const newCustomerId = `c0000000-0000-0000-0000-${Date.now().toString().slice(-12).padStart(12, '0')}`;
    const newUser: AuthUser = {
      id: newCustomerId,
      fullName: dto.fullName.trim(),
      email: dto.email.trim().toLowerCase(),
      phone: dto.phone.trim(),
      role: 'CUSTOMER',
      type: 'CUSTOMER',
      idNumber: dto.idNumber || '079201000999',
      licenseClass: dto.licenseClass || 'A1',
      licenseNumber: dto.licenseNumber || 'A1-9999888',
      address: dto.address || 'TP. Hồ Chí Minh',
      password: dto.password,
    };

    this.dynamicUsers.push(newUser);

    // Lưu vào Supabase Database nếu có kết nối
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        await client.from('customers').insert({
          customer_id: newCustomerId,
          full_name: newUser.fullName,
          phone: newUser.phone,
          email: newUser.email,
          address: newUser.address,
          id_type: 'CCCD',
          id_number: newUser.idNumber,
          license_number: newUser.licenseNumber,
          is_restricted: false,
        });
      }
    } catch (err) {
      console.warn('Lưu customer vào DB gặp lỗi (fallback in-memory):', err);
    }

    const { password, ...safeUser } = newUser;
    return {
      message: 'Đăng ký tài khoản thành công',
      access_token: `demo-jwt-${newUser.id}`,
      user: safeUser,
    };
  }

  /**
   * Đăng nhập nhanh 1-Click phục vụ Demo Chấm điểm Giữa kỳ (Quick Demo Login)
   */
  async quickLogin(
    roleKey: string,
  ): Promise<{ access_token: string; user: Omit<AuthUser, 'password'>; message: string }> {
    let targetUser: AuthUser | undefined;

    switch (roleKey) {
      case 'CUSTOMER_A1':
        targetUser = SEED_AUTH_USERS[0]; // Thuận - Bằng A1
        break;
      case 'CUSTOMER_A':
        targetUser = SEED_AUTH_USERS[1]; // Trạng - Bằng A
        break;
      case 'STAFF':
        targetUser = SEED_AUTH_USERS[2]; // Sang - Staff Q1
        break;
      case 'ADMIN':
        targetUser = SEED_AUTH_USERS[3]; // Quản trị viên
        break;
      default:
        targetUser = SEED_AUTH_USERS[0];
    }

    const { password, ...safeUser } = targetUser;
    return {
      message: `Đăng nhập thành công với vai trò ${safeUser.role}`,
      access_token: `demo-jwt-${targetUser.id}`,
      user: safeUser,
    };
  }

  /**
   * Lấy chi tiết Profile của người dùng hiện tại
   */
  async getCurrentUserProfile(userId: string): Promise<any> {
    const allUsers = this.getAllUsers();
    const found = allUsers.find((u) => u.id === userId);

    if (found) {
      const { password, ...safeProfile } = found;
      return {
        type: found.type,
        role: found.role,
        branch_id: found.branchId || null,
        profile: safeProfile,
      };
    }

    // Thử truy vấn database Supabase
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        // 1. Kiểm tra bảng staffs (tra theo user_id hoặc staff_id)
        const { data: staff } = await client
          .from('staffs')
          .select('*')
          .or(`user_id.eq.${userId},staff_id.eq.${userId}`)
          .maybeSingle();

        if (staff) {
          return {
            type: 'STAFF',
            role: staff.role,
            branch_id: staff.branch_id,
            profile: {
              id: staff.staff_id || userId,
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
        const { data: cust } = await client
          .from('customers')
          .select('*')
          .or(`user_id.eq.${userId},customer_id.eq.${userId}`)
          .maybeSingle();

        if (cust) {
          return {
            type: 'CUSTOMER',
            role: 'CUSTOMER',
            profile: {
              id: cust.customer_id || userId,
              fullName: cust.full_name,
              email: cust.email,
              phone: cust.phone,
              role: 'CUSTOMER',
              type: 'CUSTOMER',
              idNumber: cust.id_number,
              licenseNumber: cust.license_number,
              address: cust.address,
            },
          };
        }
      }
    } catch (err) {
      console.warn('Lỗi khi truy vấn Supabase profile:', err);
    }

    throw new NotFoundException('Không tìm thấy thông tin người dùng');
  }

  findUserById(userId: string): AuthUser | undefined {
    return this.getAllUsers().find((u) => u.id === userId);
  }
}
