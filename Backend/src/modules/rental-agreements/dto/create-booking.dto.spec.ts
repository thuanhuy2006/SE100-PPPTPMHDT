import * as assert from 'node:assert/strict';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateBookingDto } from './create-booking.dto';

describe('CreateBookingDto', () => {
  it('no longer accepts buffer_days, which the database never stored (BE1-14)', async () => {
    const dto = plainToInstance(CreateBookingDto, {
      customer_id: '6f1c2b8e-1d2a-4c3b-9e4f-5a6b7c8d9e0f',
      pickup_branch_id: '7a1c2b8e-1d2a-4c3b-9e4f-5a6b7c8d9e0f',
      return_branch_id: '7a1c2b8e-1d2a-4c3b-9e4f-5a6b7c8d9e0f',
      expected_pickup_at: '2027-01-10T01:00:00Z',
      expected_return_at: '2027-01-12T01:00:00Z',
      items: [{ model_id: '8b1c2b8e-1d2a-4c3b-9e4f-5a6b7c8d9e0f' }],
      buffer_days: 3,
    });

    const errors = await validate(dto, { whitelist: true, forbidNonWhitelisted: true });
    assert.deepEqual(
      errors.map((e) => e.property),
      ['buffer_days'],
    );
  });
});
