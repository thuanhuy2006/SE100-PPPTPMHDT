import { Injectable, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, SupabaseClient } from '@supabase/supabase-js';

/**
 * ============================================================================
 * SUPABASE SERVICE
 * ============================================================================
 * Cung cấp Supabase Client sử dụng SERVICE_ROLE_KEY.
 * Dừng ngay khi khởi động nếu thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY.
 * ============================================================================
 */
@Injectable()
export class SupabaseService implements OnModuleInit {
  private client: SupabaseClient;

  constructor(private configService: ConfigService) {}

  onModuleInit() {
    const rawUrl = this.configService.get<string>('SUPABASE_URL')?.trim();
    const rawKey = this.configService.get<string>('SUPABASE_SERVICE_ROLE_KEY')?.trim();

    const missingVars: string[] = [];
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
      missingVars.push('SUPABASE_URL (phải là URL http/https hợp lệ)');
    }
    if (!rawKey) {
      missingVars.push('SUPABASE_SERVICE_ROLE_KEY');
    }

    if (missingVars.length > 0) {
      throw new Error(
        `[SupabaseService] Thiếu cấu hình biến môi trường bắt buộc: ${missingVars.join(', ')}. ` +
          'Vui lòng tạo file .env ở thư mục gốc từ .env.example trước khi khởi động backend.',
      );
    }

    this.client = createClient(rawUrl!, rawKey!, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  getClient(): SupabaseClient {
    return this.client;
  }
}
