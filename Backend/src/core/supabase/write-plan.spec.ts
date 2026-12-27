import { BadRequestException, ConflictException } from '@nestjs/common';
import { __resetWritePlanWarning, applyWritePlan, WritePlanOp } from './write-plan';

describe('applyWritePlan', () => {
  const ops: WritePlanOp[] = [
    {
      op: 'update',
      table: 'rental_agreement_items',
      match: { item_id: 'i-1', status: 'CHECKED_OUT' },
      values: { status: 'CHECKED_IN', checkin_condition: undefined },
      min_rows: 1,
    },
    { op: 'insert', table: 'receivable_debts', values: { customer_id: 'c-1', amount: 1000 } },
  ];

  beforeEach(() => __resetWritePlanWarning());

  it('gửi cả kế hoạch trong một lời gọi RPC (một transaction) và bỏ giá trị undefined', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: [{ rows: 1 }, { debt_id: 'd-1' }], error: null });
    const from = jest.fn();

    const result = await applyWritePlan({ rpc, from }, ops);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0][0]).toBe('fn_apply_write_plan');
    expect(rpc.mock.calls[0][1].p_ops[0].values).toEqual({ status: 'CHECKED_IN' });
    expect(from).not.toHaveBeenCalled();
    expect(result).toEqual([{ rows: 1 }, { debt_id: 'd-1' }]);
  });

  it('điều kiện chặn bị vi phạm trong DB -> 409, không chạy tuần tự', async () => {
    const rpc = jest.fn().mockResolvedValue({
      data: null,
      error: { code: 'P0001', message: 'WRITE_PLAN_GUARD: update on rental_agreement_items matched 0 row(s)' },
    });
    const from = jest.fn();

    await expect(applyWritePlan({ rpc, from }, ops)).rejects.toBeInstanceOf(ConflictException);
    expect(from).not.toHaveBeenCalled();
  });

  it('lỗi DB khác -> 400', async () => {
    const rpc = jest.fn().mockResolvedValue({ data: null, error: { code: '23514', message: 'check violation' } });
    await expect(applyWritePlan({ rpc, from: jest.fn() }, ops)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('DB chưa áp migration 011 -> chạy tuần tự, vẫn giữ điều kiện chặn', async () => {
    const calls: any[] = [];
    let updateRows: any[] = [{ item_id: 'i-1' }];
    const from = jest.fn((table: string) => {
      const chain: any = {};
      chain.update = jest.fn((v: any) => {
        calls.push(['update', table, v]);
        return chain;
      });
      chain.insert = jest.fn((v: any) => {
        calls.push(['insert', table, v]);
        return chain;
      });
      chain.eq = jest.fn((c: string, v: any) => {
        calls.push(['eq', c, v]);
        return chain;
      });
      chain.select = jest.fn(() => chain);
      chain.single = jest.fn(() => Promise.resolve({ data: { debt_id: 'd-1' }, error: null }));
      chain.then = (ok: any, fail: any) => Promise.resolve({ data: updateRows, error: null }).then(ok, fail);
      return chain;
    });
    const rpc = jest.fn().mockResolvedValue({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.fn_apply_write_plan(p_ops)' },
    });

    await applyWritePlan({ rpc, from }, ops);
    expect(calls).toEqual([
      ['update', 'rental_agreement_items', { status: 'CHECKED_IN' }],
      ['eq', 'item_id', 'i-1'],
      ['eq', 'status', 'CHECKED_OUT'],
      ['insert', 'receivable_debts', { customer_id: 'c-1', amount: 1000 }],
    ]);

    // Item đã được nhận trước đó -> dừng ngay ở bước chặn, không tạo công nợ
    calls.length = 0;
    updateRows = [];
    await expect(applyWritePlan({ rpc, from }, ops)).rejects.toBeInstanceOf(ConflictException);
    expect(calls.some((c) => c[0] === 'insert')).toBe(false);
  });
  it('BE1-24: DB chưa có bảng lịch sử đổi xe -> chạy lại kế hoạch không có bước ghi bảng đó', async () => {
    const calls: any[] = [];
    const client = {
      rpc: jest.fn(async (_fn: string, args: any) => {
        calls.push(args.p_ops);
        if (args.p_ops.some((o: any) => o.table === 'rental_item_vehicle_history')) {
          return { data: null, error: { message: 'WRITE_PLAN_INVALID: table rental_item_vehicle_history is not allowed' } };
        }
        return { data: [{ rows: 1 }], error: null };
      }),
    };
    const res = await applyWritePlan(client, [
      { op: 'update', table: 'vehicles', match: { vehicle_id: 'v1' }, values: { status: 'RENTED' } },
      { op: 'insert', table: 'rental_item_vehicle_history', values: { item_id: 'it-1' } },
    ]);
    expect(calls).toHaveLength(2);
    expect(calls[1].map((o: any) => o.table)).toEqual(['vehicles']);
    expect(res).toEqual([{ rows: 1 }]);
  });
});
