import { BadRequestException } from '@nestjs/common';
import { ReturnChargeInput, SurchargePolicy } from '@shared/types';
import {
  computeLateFee,
  computeUnusedRent,
  debtDueDate,
  priceReturnCharges,
  unpaidRentalDebtOp,
} from './return-money';

const policy = (
  policy_code: string,
  category: SurchargePolicy['category'],
  amount: number,
  charge_type: SurchargePolicy['charge_type'] = 'FIXED_AMOUNT',
): SurchargePolicy => ({
  policy_id: `p-${policy_code}`,
  policy_code,
  policy_name: `Mục ${policy_code}`,
  category,
  charge_type,
  amount,
  is_active: true,
  created_at: '',
  updated_at: '',
});

const POLICIES = [
  policy('HELMET_LOST', 'ACCESSORY', 150000),
  policy('RAINCOAT_LOST', 'ACCESSORY', 50000),
  policy('LOCK_LOST', 'ACCESSORY', 80000),
  policy('HEAVY_DIRT_CLEANING', 'CLEANING', 70000),
  policy('LIGHT_SCRATCH', 'DAMAGE', 20, 'PERCENT_DAILY_PRICE'),
];

const price = (
  charges: ReturnChargeInput[],
  accessories: { name: string; quantity: number }[] | null = [
    { name: 'Mũ bảo hiểm nửa đầu', quantity: 2 },
  ],
) => priceReturnCharges({ charges, policies: POLICIES, dailyPrice: 150000, accessories });

describe('return-money', () => {
  it.each([
    [0, 0],
    [2, 0],
    [2.01, 75000],
    [6, 75000],
    [6.01, 150000],
    [24, 150000],
    [24.5, 300000],
  ])('trễ %s giờ, đơn giá 150000 -> %s', (h, fee) => expect(computeLateFee(150000, h)).toBe(fee));

  it('[NV-06] hạn công nợ theo số ngày truyền vào; không truyền thì 7 ngày', () => {
    const now = new Date('2026-12-28T18:00:00Z'); // 01:00 ngày 29 giờ Việt Nam
    const agreement = { agreement_id: 'a', customer_id: 'c', remaining_amount: '300000.00' };
    expect(debtDueDate(now)).toBe('2027-01-05');
    expect(debtDueDate(now, 10)).toBe('2027-01-08');
    expect(unpaidRentalDebtOp(agreement, 'b', now).values.due_date).toBe('2027-01-05');
    expect(unpaidRentalDebtOp(agreement, 'b', now, 10).values.due_date).toBe('2027-01-08');
  });

  it('tính theo biểu phí, gồm cả mục tính theo phần trăm đơn giá ngày', () => {
    const lines = price([
      { policy_code: 'HELMET_LOST', quantity: 2 },
      { policy_code: 'LIGHT_SCRATCH', quantity: 1 },
    ]);
    expect(lines.map((l) => l.amount)).toEqual([300000, 30000]);
    expect(lines[0]).toEqual({
      policy_code: 'HELMET_LOST',
      policy_name: 'Mục HELMET_LOST',
      category: 'ACCESSORY',
      quantity: 2,
      unit_amount: 150000,
      amount: 300000,
    });
  });

  it('nhận ra phụ kiện dù tên ghi khác nhau', () => {
    expect(() => price([{ policy_code: 'HELMET_LOST', quantity: 2 }])).not.toThrow();
    expect(() => price([{ policy_code: 'HELMET_LOST', quantity: 3 }])).toThrow(BadRequestException);
    expect(() =>
      price([{ policy_code: 'HELMET_LOST', quantity: 2 }], [{ name: 'Mũ bảo hiểm', quantity: 2 }]),
    ).not.toThrow();
  });

  it('không tính mất phụ kiện chưa từng giao', () => {
    expect(() => price([{ policy_code: 'RAINCOAT_LOST', quantity: 1 }])).toThrow(
      BadRequestException,
    );
    expect(() => price([{ policy_code: 'HELMET_LOST', quantity: 1 }], null)).toThrow(
      BadRequestException,
    );
  });

  it('phụ kiện thiếu tên không gây lỗi 500 (TypeError)', () => {
    const malformed = [
      { quantity: 2 } as any,
      { name: null as any, quantity: 1 },
      { name: 'Mũ bảo hiểm', quantity: 1 },
    ];
    expect(price([{ policy_code: 'HELMET_LOST', quantity: 1 }], malformed)[0].amount).toBe(150000);
    expect(() => price([{ policy_code: 'HELMET_LOST', quantity: 2 }], malformed)).toThrow(
      BadRequestException,
    );
  });

  it('phụ kiện do ADMIN tự thêm không bị giới hạn theo số đã giao', () => {
    expect(price([{ policy_code: 'LOCK_LOST', quantity: 1 }])[0].amount).toBe(80000);
  });

  it.each<[string, ReturnChargeInput[]]>([
    ['mã không có trong biểu phí', [{ policy_code: 'KHONG_CO', quantity: 1 }]],
    [
      'một mã xuất hiện hai lần',
      [
        { policy_code: 'HELMET_LOST', quantity: 1 },
        { policy_code: 'HELMET_LOST', quantity: 1 },
      ],
    ],
    ['vệ sinh với số lượng 2', [{ policy_code: 'HEAVY_DIRT_CLEANING', quantity: 2 }]],
    ['số lượng 0', [{ policy_code: 'LIGHT_SCRATCH', quantity: 0 }]],
    ['số lượng lẻ', [{ policy_code: 'LIGHT_SCRATCH', quantity: 1.5 }]],
  ])('từ chối: %s', (_name, charges) => {
    expect(() => price(charges)).toThrow(BadRequestException);
  });

  const unused = (over: { hoursUsed: number; discountAmount?: number }) =>
    computeUnusedRent({ dailyPrice: 150000, rentalDays: 3, discountAmount: 0, ...over });

  it.each([
    [1.5, 450000],
    [2, 300000],
    [30, 150000],
    [100, 0],
  ])('tiền chưa dùng sau %s giờ, 3 ngày x 150000 -> %s', (hoursUsed, amount) =>
    expect(unused({ hoursUsed })).toBe(amount),
  );

  it('trừ khuyến mãi của xe', () =>
    expect(unused({ discountAmount: 50000, hoursUsed: 30 })).toBe(100000));
});
