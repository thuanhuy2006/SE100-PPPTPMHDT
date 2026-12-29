import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { MailService } from './mail.service';

describe('MailService', () => {
  const invoke = jest.fn();
  const create = (env: Record<string, string>) =>
    new MailService(
      { get: (key: string) => env[key] } as any,
      { getClient: () => ({ functions: { invoke } }) } as any,
    );

  beforeEach(() => invoke.mockReset());
  afterEach(() => jest.restoreAllMocks());

  it('MAIL_VIA_SUPABASE=true: gửi qua Edge Function, kể cả khi còn cấu hình SMTP', async () => {
    invoke.mockResolvedValue({ data: { ok: true }, error: null });
    const service = create({
      MAIL_VIA_SUPABASE: 'true',
      SMTP_HOST: 'smtp.gmail.com',
      SMTP_USER: 'a@gmail.com',
      SMTP_PASS: 'x',
    });
    await service.send('khach@example.com', 'Mã', '123456');
    expect(invoke).toHaveBeenCalledWith('send-mail', {
      body: { to: 'khach@example.com', subject: 'Mã', text: '123456' },
    });
  });

  it('Edge Function lỗi: trả 503 và ghi nguyên nhân thật ra log', async () => {
    const log = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    invoke.mockResolvedValue({
      data: null,
      error: { message: 'non-2xx', context: new Response('{"error":"Invalid login"}') },
    });
    await expect(
      create({ MAIL_VIA_SUPABASE: 'true' }).send('khach@example.com', 'Mã', '1'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Invalid login'));
  });

  it('chưa cấu hình gì: chỉ ghi log, không gọi Edge Function', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    await create({}).send('khach@example.com', 'Mã', '1');
    expect(warn).toHaveBeenCalled();
    expect(invoke).not.toHaveBeenCalled();
  });
});
