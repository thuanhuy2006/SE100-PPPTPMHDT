import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SupabaseService } from './core/supabase/supabase.service';

@Injectable()
export class AppService {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly configService: ConfigService,
  ) {}

  getHello(): string {
    return 'SE100 Backend API is running!';
  }

  async checkSupabaseHealth(): Promise<{
    configured: boolean;
    connected: boolean;
    branchCount: number | null;
    message: string;
  }> {
    const rawUrl = this.configService.get<string>('SUPABASE_URL');
    const rawKey = this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY');
    const configured = Boolean(rawUrl && rawUrl.startsWith('http') && rawKey);

    if (!configured) {
      return {
        configured: false,
        connected: false,
        branchCount: null,
        message: 'SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY chưa được cấu hình trong .env',
      };
    }

    try {
      const client = this.supabaseService.getClient();
      const { count, error } = await client
        .from('branches')
        .select('branch_id', { count: 'exact', head: true });

      if (error) {
        return {
          configured: true,
          connected: false,
          branchCount: null,
          message: `Không truy vấn được bảng branches trên Supabase: ${error.message}`,
        };
      }

      return {
        configured: true,
        connected: true,
        branchCount: count ?? 0,
        message: 'Đã kết nối Supabase PostgreSQL thành công',
      };
    } catch (err: any) {
      return {
        configured: true,
        connected: false,
        branchCount: null,
        message: `Lỗi kết nối Supabase: ${err?.message || 'Lỗi không xác định'}`,
      };
    }
  }
}
