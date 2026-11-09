import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import * as crypto from 'crypto';
import { SupabaseService } from '../../core/supabase/supabase.service';
import { CreateCustomerDto } from './dto/create-customer.dto';
import { UpdateCustomerDto } from './dto/update-customer.dto';

export const SEED_CUSTOMERS = [
  {
    customer_id: 'c0000000-0000-0000-0000-000000000001',
    full_name: 'Nguyễn Văn Thuận',
    phone: '0987654321',
    email: 'thuan.nguyen@example.com',
    address: 'Khu phố 6, Linh Trung, Thủ Đức, TP.HCM',
    id_type: 'CCCD',
    id_number: '079201000123',
    license_number: 'A1-8899123',
    is_restricted: false,
    created_at: new Date().toISOString(),
  },
  {
    customer_id: 'c0000000-0000-0000-0000-000000000002',
    full_name: 'Lê Văn Trạng',
    phone: '0912345678',
    email: 'trang.le@example.com',
    address: 'Quận Cầu Giấy, Hà Nội',
    id_type: 'CCCD',
    id_number: '001201000456',
    license_number: 'A1-7788456',
    is_restricted: false,
    created_at: new Date().toISOString(),
  },
];

@Injectable()
export class CustomersService {
  constructor(private supabaseService: SupabaseService) {}

  async findAll(search?: string): Promise<any[]> {
    try {
      const client = this.supabaseService.getClient();
      let query = client.from('customers').select('*');

      if (search) {
        query = query.or(`full_name.ilike.%${search}%,phone.ilike.%${search}%,id_number.ilike.%${search}%`);
      }

      const { data, error } = await query.order('created_at', { ascending: false });
      if (!error && data && data.length > 0) return data;
    } catch {}

    return SEED_CUSTOMERS;
  }

  async findOne(customerId: string): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const { data, error } = await client
          .from('customers')
          .select('*, receivable_debts(*)')
          .eq('customer_id', customerId)
          .single();

        if (!error && data) return data;
      }
    } catch {}

    const found = SEED_CUSTOMERS.find((c) => c.customer_id === customerId);
    if (!found) {
      throw new NotFoundException(`Customer with ID ${customerId} not found`);
    }
    return found;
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
    } catch {}

    const found = SEED_CUSTOMERS.find((c) => (c as any).user_id === userId);
    return found || null;
  }

  async create(dto: CreateCustomerDto): Promise<any> {
    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const { data, error } = await client
          .from('customers')
          .insert([
            {
              full_name: dto.full_name,
              phone: dto.phone,
              email: dto.email,
              address: dto.address,
              id_type: dto.id_type || 'CCCD',
              id_number: dto.id_number,
              license_number: dto.license_number,
              is_restricted: false,
            },
          ])
          .select()
          .single();

        if (!error && data) {
          return data;
        }
        if (error) {
          console.warn('⚠️ [CustomersService.create] Supabase insert warning:', error.message);
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [CustomersService.create] Supabase exception:', e.message);
    }

    // In-memory fallback with standard UUID
    const newCust = {
      customer_id: crypto.randomUUID(),
      full_name: dto.full_name,
      phone: dto.phone,
      email: dto.email,
      address: dto.address,
      id_type: dto.id_type || 'CCCD',
      id_number: dto.id_number,
      license_number: dto.license_number,
      is_restricted: false,
      created_at: new Date().toISOString(),
    };
    return newCust;
  }

  async update(customerId: string, dto: UpdateCustomerDto, callerUser?: any): Promise<any> {
    const updatePayload: Record<string, any> = { ...dto };
    // Authorization check: If caller is CUSTOMER, strip is_restricted to prevent self-unblocking
    if (callerUser && callerUser.role === 'CUSTOMER') {
      delete updatePayload.is_restricted;
    }
    updatePayload.updated_at = new Date().toISOString();

    try {
      const client = this.supabaseService.getClient();
      if (client) {
        const { data, error } = await client
          .from('customers')
          .update(updatePayload)
          .eq('customer_id', customerId)
          .select()
          .single();

        if (!error && data) {
          return data;
        }
        if (error) {
          console.warn('⚠️ [CustomersService.update] Supabase update warning:', error.message);
        }
      }
    } catch (e: any) {
      console.warn('⚠️ [CustomersService.update] Supabase exception:', e.message);
    }

    const found = await this.findOne(customerId);
    return { ...found, ...updatePayload };
  }

  async checkEligibility(customerId: string): Promise<{ eligible: boolean; reason?: string; debts?: any[] }> {
    try {
      const client = this.supabaseService.getClient();
      const { data: customer, error: custError } = await client
        .from('customers')
        .select('*, receivable_debts(*)')
        .eq('customer_id', customerId)
        .single();

      if (!custError && customer) {
        if (customer.is_restricted) {
          return {
            eligible: false,
            reason: 'Tài khoản khách hàng đang bị tạm khóa do vi phạm chính sách trước đây',
          };
        }

        const unpaidDebts = (customer.receivable_debts || []).filter(
          (d: any) => d.status === 'UNPAID' || d.status === 'OVERDUE',
        );
        if (unpaidDebts.length > 0) {
          return {
            eligible: false,
            reason: 'Khách hàng có khoản nợ bồi thường vi phạm chưa thanh toán',
            debts: unpaidDebts,
          };
        }

        return { eligible: true };
      }
    } catch {}

    // Fallback: check seed customers
    const found = SEED_CUSTOMERS.find((c) => c.customer_id === customerId);
    if (found && found.is_restricted) {
      return { eligible: false, reason: 'Tài khoản khách hàng đang bị tạm khóa' };
    }

    return { eligible: true };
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
      throw new BadRequestException('Customer must be at least 18 years old');
    }
    if (licenseClass === 'A1' && displacementCc > 125) {
      throw new BadRequestException(
        'Class A1 is only eligible for motorbikes <= 125cc; > 125cc requires Class A',
      );
    }
    return { eligible: true, reasons: [] };
  }
}
