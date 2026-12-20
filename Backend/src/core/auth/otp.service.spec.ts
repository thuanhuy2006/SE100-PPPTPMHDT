import { BadRequestException } from '@nestjs/common';
import { createHash } from 'crypto';
import { OtpService } from './otp.service';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Query builder giả: mọi hàm trả về chính nó; maybeSingle/await trả kết quả được cấu hình. */
function setup(row: any, consumedRows: any[] = [{ otp_id: 'o1' }]) {
  const updates: any[] = [];
  const inserts: any[] = [];
  const chain: any = {};
  for (const m of ['select', 'eq', 'is', 'order', 'limit']) chain[m] = jest.fn(() => chain);
  chain.maybeSingle = jest.fn(async () => ({ data: row, error: null }));
  chain.insert = jest.fn((p: any) => (inserts.push(p), Promise.resolve({ error: null })));
  chain.update = jest.fn((p: any) => (updates.push(p), chain));
  chain.then = (resolve: any) => resolve({ data: consumedRows, error: null });

  const mail = { send: jest.fn().mockResolvedValue(undefined) };
  const service = new OtpService({ getClient: () => ({ from: () => chain }) } as any, mail as any);
  return { service, mail, updates, inserts };
}

const validRow = (over: any = {}) => ({
  otp_id: 'o1',
  code_hash: sha('123456'),
  expires_at: new Date(Date.now() + 60_000).toISOString(),
  attempts: 0,
  ...over,
});

describe('OtpService', () => {
  it('send: lưu hash (không lưu mã gốc) và gửi mã 6 số qua email', async () => {
    const { service, mail, inserts } = setup(null);
    await service.send('a@x.com', 'REGISTER');
    const code = mail.send.mock.calls[0][2].match(/\d{6}/)[0];
    expect(inserts[0].code_hash).toBe(sha(code));
    expect(JSON.stringify(inserts[0])).not.toContain(code);
  });

  it('send: chặn gửi lại trong 60 giây', async () => {
    const { service, mail } = setup({ created_at: new Date().toISOString() });
    await expect(service.send('a@x.com', 'REGISTER')).rejects.toThrow(BadRequestException);
    expect(mail.send).not.toHaveBeenCalled();
  });

  it('verify: mã đúng thì đánh dấu đã dùng', async () => {
    const { service, updates } = setup(validRow());
    await service.verify('a@x.com', 'REGISTER', '123456');
    expect(updates[0].consumed_at).toBeDefined();
  });

  it('verify(consume=false): mã đúng không đánh dấu đã dùng', async () => {
    const { service, updates } = setup(validRow());
    await service.verify('a@x.com', 'RESET_PASSWORD', '123456', false);
    expect(updates).toHaveLength(0);
  });

  it('verify: mã sai thì tăng attempts', async () => {
    const { service, updates } = setup(validRow({ attempts: 2 }));
    await expect(service.verify('a@x.com', 'REGISTER', '000000')).rejects.toThrow('không chính xác');
    expect(updates[0]).toEqual({ attempts: 3 });
  });

  it('verify: từ chối mã hết hạn, quá 5 lần sai, không tồn tại, hoặc đã bị dùng', async () => {
    const expired = validRow({ expires_at: new Date(Date.now() - 1).toISOString() });
    await expect(setup(expired).service.verify('a@x.com', 'REGISTER', '123456')).rejects.toThrow('hết hạn');
    await expect(setup(validRow({ attempts: 5 })).service.verify('a@x.com', 'REGISTER', '123456')).rejects.toThrow('quá nhiều lần');
    await expect(setup(null).service.verify('a@x.com', 'REGISTER', '123456')).rejects.toThrow('hết hạn');
    await expect(setup(validRow(), []).service.verify('a@x.com', 'REGISTER', '123456')).rejects.toThrow('hết hạn');
  });
});
