import { ValidationPipe } from '@nestjs/common';
import { RentalAgreementsController } from '../rental-agreements.controller';

/** Chạy body qua đúng kiểu mà NestJS đọc được từ tham số `@Body()` của API hủy đơn. */
const parse = async (body: unknown) => {
  const types = Reflect.getMetadata('design:paramtypes', RentalAgreementsController.prototype, 'cancel');
  return new ValidationPipe({ whitelist: true, transform: true }).transform(body, { type: 'body', metatype: types[1] });
};

describe('PUT /rental-agreements/:id/cancel: kiểm tra lý do hủy', () => {
  it.each(['CUSTOMER_CANCELLED', 'NO_SHOW', 'PAYMENT_FAILED', 'CUSTOMER_FAULT', 'COMPANY_FAULT'])('nhận %s', async (r) => {
    await expect(parse({ cancel_reason: r, reason: 'Đổi lịch' })).resolves.toMatchObject({ cancel_reason: r });
  });

  it.each(['COMPANY_FALUT', 'DEPOSIT_EXPIRED', '', 1])(
    'từ chối %p: trước đây lý do lạ bị hiểu là khách có lỗi nên khách mất cọc',
    async (r) => {
      await expect(parse({ cancel_reason: r })).rejects.toMatchObject({ status: 400 });
    },
  );

  it('không gửi lý do thì vẫn hủy được như trước', async () => {
    await expect(parse({})).resolves.toEqual({});
    await expect(parse(undefined)).resolves.toEqual({});
  });
});
