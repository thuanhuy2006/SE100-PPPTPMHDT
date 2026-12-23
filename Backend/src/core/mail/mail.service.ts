import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createTransport, Transporter } from 'nodemailer';

/**
 * Gửi email qua SMTP (vd. Gmail + App Password).
 * Thiếu SMTP_HOST/SMTP_USER/SMTP_PASS: chỉ ghi nội dung ra log để dev/test không cần SMTP.
 */
@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: Transporter | null;
  private readonly from: string;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST');
    const user = config.get<string>('SMTP_USER');
    const pass = config.get<string>('SMTP_PASS');
    const port = Number(config.get<string>('SMTP_PORT') || 465);
    this.from = config.get<string>('MAIL_FROM') || user || 'no-reply@localhost';
    this.transporter =
      host && user && pass
        ? createTransport({ host, port, secure: port === 465, auth: { user, pass } })
        : null;
  }

  async send(to: string, subject: string, text: string): Promise<void> {
    if (!this.transporter) {
      this.logger.warn(`[SMTP chưa cấu hình] To: ${to} | ${subject}\n${text}`);
      return;
    }
    try {
      await this.transporter.sendMail({ from: this.from, to, subject, text });
    } catch (e) {
      this.logger.error(`Gửi email tới ${to} thất bại: ${(e as Error).message}`);
      throw new ServiceUnavailableException('Không gửi được email, vui lòng thử lại sau');
    }
  }
}
