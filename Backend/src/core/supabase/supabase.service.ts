import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * ============================================================================
 * SUPABASE SERVICE
 * ============================================================================
 * Cung cấp Supabase Client sử dụng SERVICE_ROLE_KEY để backend thực hiện các
 * tác vụ bảo mật cao hoặc bypass RLS khi cần xử lý nghiệp vụ nội bộ.
 *
 * PHÂN CÔNG: Core Team / Tech Lead
 * ============================================================================
 */
@Injectable()
export class SupabaseService implements OnModuleInit {
  private client: SupabaseClient;

  constructor(private configService: ConfigService) {}

  onModuleInit() {
    const supabaseUrl = this.configService.get<string>('SUPABASE_URL');
    const serviceRoleKey = this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !serviceRoleKey) {
      console.warn('⚠️ [SupabaseService] Thiếu cấu hình SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY trong file .env');
    }

    this.client = createClient(supabaseUrl || '', serviceRoleKey || '', {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  getClient(): SupabaseClient {
    // TODO: Bổ sung cơ chế retry hoặc kiểm tra health check nếu kết nối Supabase bị gián đoạn
    return this.client;
  }
}
