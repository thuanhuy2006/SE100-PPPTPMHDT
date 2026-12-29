import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';
import { SupabaseService } from '../supabase/supabase.service';

/**
 * Gửi email theo thứ tự ưu tiên:
 * 1. MAIL_VIA_SUPABASE=true: gọi Edge Function `send-mail` qua HTTPS (dùng khi host chặn cổng SMTP).
 * 2. Đủ SMTP_HOST/SMTP_USER/SMTP_PASS: gửi thẳng qua SMTP (vd. Gmail + App Password).
 * 3. Không có gì: chỉ ghi nội dung ra log để dev/test không cần SMTP.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly viaSupabase: boolean;
  private readonly transporter: Transporter | null;
  private readonly from: string;

  constructor(
    config: ConfigService,
    private readonly supabaseService: SupabaseService,
  ) {
    const host = config.get<string>('SMTP_HOST');
    const user = config.get<string>('SMTP_USER');
    const pass = config.get<string>('SMTP_PASS');
    const port = Number(config.get<string>('SMTP_PORT') || 465);
    this.viaSupabase = config.get<string>('MAIL_VIA_SUPABASE') === 'true';
    this.from = config.get<string>('MAIL_FROM') || user || 'no-reply@localhost';
    this.transporter =
      host && user && pass
        ? createTransport({ host, port, secure: port === 465, auth: { user, pass } })
        : null;
  }

  async send(to: string, subject: string, text: string): Promise<void> {
    if (!this.viaSupabase && !this.transporter) {
      this.logger.warn(`[SMTP chưa cấu hình] To: ${to} | ${subject}\n${text}`);
      return;
    }
    try {
      if (this.viaSupabase) await this.sendViaSupabase(to, subject, text);
      else await this.transporter!.sendMail({ from: this.from, to, subject, text });
    } catch (e) {
      this.logger.error(`Gửi email tới ${to} thất bại: ${(e as Error).message}`);
      throw new ServiceUnavailableException('Không gửi được email, vui lòng thử lại sau');
    }
  }

  private async sendViaSupabase(to: string, subject: string, text: string): Promise<void> {
    const { error } = await this.supabaseService
      .getClient()
      .functions.invoke('send-mail', { body: { to, subject, text } });
    if (!error) return;
    // Lỗi HTTP: nội dung thật nằm trong response, error.message chỉ là câu chung chung
    const detail = error.context instanceof Response ? await error.context.text() : '';
    throw new Error(detail || error.message);
  }
}
