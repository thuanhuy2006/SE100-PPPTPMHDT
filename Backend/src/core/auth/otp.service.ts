import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { OtpPurpose } from '@shared/types';
import { SupabaseService } from '../supabase/supabase.service';
import { MailService } from '../mail/mail.service';

const OTP_TTL_MS = 5 * 60_000;
const RESEND_COOLDOWN_MS = 60_000;
const MAX_ATTEMPTS = 5;

const hashCode = (code: string) => createHash('sha256').update(code).digest('hex');

const MAIL_SUBJECT: Record<OtpPurpose, string> = {
  REGISTER: 'Mã xác thực đăng ký tài khoản Motogo',
  RESET_PASSWORD: 'Mã đặt lại mật khẩu Motogo',
};

/**
 * Mã OTP 6 số gửi qua email: hết hạn sau 5 phút, tối đa 5 lần nhập sai,
 * gửi lại sau 60 giây. Chỉ lưu hash SHA-256 (bảng email_otps, migration 012).
 */
@Injectable()
export class OtpService {
  constructor(
    private readonly supabaseService: SupabaseService,
    private readonly mailService: MailService,
  ) {}

  async send(email: string, purpose: OtpPurpose): Promise<void> {
    const db = this.supabaseService.getClient();

    const { data: last } = await db
      .from('email_otps')
      .select('created_at')
      .eq('email', email)
      .eq('purpose', purpose)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (last && Date.now() - new Date(last.created_at).getTime() < RESEND_COOLDOWN_MS) {
      throw new BadRequestException('Vui lòng đợi 60 giây trước khi gửi lại mã');
    }

    const code = randomInt(0, 1_000_000).toString().padStart(6, '0');
    const { error } = await db.from('email_otps').insert({
      email,
      purpose,
      code_hash: hashCode(code),
      expires_at: new Date(Date.now() + OTP_TTL_MS).toISOString(),
    });
    if (error) throw new BadRequestException(`Không tạo được mã OTP: ${error.message}`);

    await this.mailService.send(
      email,
      MAIL_SUBJECT[purpose],
      `Mã xác thực của bạn là: ${code}\n\nMã có hiệu lực trong 5 phút. Không chia sẻ mã này cho bất kỳ ai.`,
    );
  }

  /**
   * Ném BadRequestException nếu mã sai/hết hạn; đúng thì đánh dấu đã dùng (dùng 1 lần).
   * consume=false: chỉ kiểm tra (mã sai vẫn tính vào giới hạn 5 lần), không đánh dấu đã dùng.
   */
  async verify(email: string, purpose: OtpPurpose, code: string, consume = true): Promise<void> {
    const db = this.supabaseService.getClient();

    const { data: otp } = await db
      .from('email_otps')
      .select('otp_id, code_hash, expires_at, attempts')
      .eq('email', email)
      .eq('purpose', purpose)
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!otp || new Date(otp.expires_at).getTime() < Date.now()) {
      throw new BadRequestException('Mã OTP không hợp lệ hoặc đã hết hạn, vui lòng gửi lại mã');
    }
    if (otp.attempts >= MAX_ATTEMPTS) {
      throw new BadRequestException('Bạn đã nhập sai quá nhiều lần, vui lòng gửi lại mã');
    }

    const ok = timingSafeEqual(Buffer.from(hashCode(code)), Buffer.from(otp.code_hash));
    if (!ok) {
      await db
        .from('email_otps')
        .update({ attempts: otp.attempts + 1 })
        .eq('otp_id', otp.otp_id);
      throw new BadRequestException('Mã OTP không chính xác');
    }
    if (!consume) return;

    // Điều kiện consumed_at IS NULL chống dùng 1 mã cho 2 request đồng thời
    const { data: consumed } = await db
      .from('email_otps')
      .update({ consumed_at: new Date().toISOString() })
      .eq('otp_id', otp.otp_id)
      .is('consumed_at', null)
      .select('otp_id');
    if (!consumed?.length) {
      throw new BadRequestException('Mã OTP không hợp lệ hoặc đã hết hạn, vui lòng gửi lại mã');
    }
  }
}
