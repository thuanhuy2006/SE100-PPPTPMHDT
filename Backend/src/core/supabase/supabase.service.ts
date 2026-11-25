import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * ============================================================================
 * SUPABASE SERVICE
 * ============================================================================
 * Cung cấp Supabase Client sử dụng SERVICE_ROLE_KEY.
 * Tự động chuyển sang chế độ Demo Offline an toàn nếu thiếu cấu hình .env.
 * ============================================================================
 */
@Injectable()
export class SupabaseService implements OnModuleInit {
  private client: SupabaseClient;

  constructor(private configService: ConfigService) {}

  onModuleInit() {
    const rawUrl = this.configService.get<string>('SUPABASE_URL');
    const rawKey = this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY');

    const supabaseUrl = rawUrl && rawUrl.startsWith('http') ? rawUrl : 'https://demo-motogo.supabase.co';
    const serviceRoleKey = rawKey || 'demo-placeholder-service-key-1234567890';

    if (!rawUrl || !rawKey) {
      console.warn('⚠️ [SupabaseService] Chưa cấu hình SUPABASE_URL/.env -> Tự động chuyển chế độ Demo Offline.');
    }

    try {
      this.client = createClient(supabaseUrl, serviceRoleKey, {
        auth: {
          autoRefreshToken: false,
          persistSession: false,
        },
      });
    } catch (err) {
      console.warn('⚠️ [SupabaseService] Khởi tạo Supabase client gặp lỗi:', err);
    }
  }

  getClient(): SupabaseClient {
    return this.client;
  }
}
