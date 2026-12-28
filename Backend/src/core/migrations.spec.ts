/**
 * @jest-environment ../test/pglite-environment.cjs
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import type { PGlite } from '@electric-sql/pglite';

declare const createPglite: () => Promise<PGlite>;

/**
 * Chạy mọi migration trên Postgres trong bộ nhớ (PGlite) và thử trigger, hàm SQL thật.
 * Các test khác giả lập Supabase nên không bắt được lỗi nằm trong file SQL.
 */
const DATABASE_DIR = join(__dirname, '../../../Database');
const MIGRATIONS_DIR = join(DATABASE_DIR, 'migrations');

const readSql = (path: string) => readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
const readMigration = (prefix: string) => {
  const file = readdirSync(MIGRATIONS_DIR).find((name) => name.startsWith(prefix) && name.endsWith('.sql'));
  if (!file) throw new Error(`Không có migration ${prefix}`);
  return readSql(join(MIGRATIONS_DIR, file));
};

/** Phần Supabase có sẵn mà migration cần tới. */
const SUPABASE_STUB = `
  CREATE ROLE anon;
  CREATE ROLE authenticated;
  CREATE ROLE service_role;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT NULL::uuid';
  CREATE SCHEMA storage;
  CREATE TABLE storage.buckets (
    id text PRIMARY KEY, name text NOT NULL, public boolean DEFAULT false,
    file_size_limit bigint, allowed_mime_types text[]
  );
  CREATE TABLE storage.objects (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text, name text);
  ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
  CREATE FUNCTION storage.foldername(name text) RETURNS text[]
    LANGUAGE sql IMMUTABLE AS $$ SELECT string_to_array(name, '/') $$;
`;

async function createMigratedDb(): Promise<PGlite> {
  const db = await createPglite();
  await db.exec(SUPABASE_STUB);
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  for (const file of files) {
    try {
      await db.exec(readSql(join(MIGRATIONS_DIR, file)));
    } catch (error) {
      throw new Error(`Migration ${file} không chạy được: ${(error as Error).message}`);
    }
  }
  return db;
}

const branchA = '10000000-0000-4000-8000-0000000000a1';
const branchB = '10000000-0000-4000-8000-0000000000b1';
const modelId = '30000000-0000-4000-8000-0000000000a1';
const customerId = '20000000-0000-4000-8000-0000000000a1';
const vehicle1 = '40000000-0000-4000-8000-0000000000a1';
const vehicle2 = '40000000-0000-4000-8000-0000000000a2';
const agreementId = '70000000-0000-4000-8000-0000000000a1';
const item1 = '80000000-0000-4000-8000-0000000000a1';
const item2 = '80000000-0000-4000-8000-0000000000a2';

/** Hợp đồng CHECKED_OUT có hai xe RENTED, nhận và trả ở trạm A. */
async function seedTwoVehicleAgreement(db: PGlite): Promise<void> {
  await db.exec(`
    INSERT INTO branches (branch_id, branch_name, address) VALUES
      ('${branchA}', 'Trạm A', 'A'), ('${branchB}', 'Trạm B', 'B');
    INSERT INTO vehicle_models (model_id, model_name, brand, vehicle_type, daily_rent_price)
      VALUES ('${modelId}', 'Vision', 'Honda', 'SCOOTER', 150000);
    INSERT INTO customers (customer_id, full_name, phone) VALUES ('${customerId}', 'Khách A', '0900000999');
    INSERT INTO vehicles (vehicle_id, model_id, current_branch_id, license_plate, status) VALUES
      ('${vehicle1}', '${modelId}', '${branchA}', '49-T1 000.01', 'RENTED'),
      ('${vehicle2}', '${modelId}', '${branchA}', '49-T1 000.02', 'RENTED');
    INSERT INTO rental_agreements (
      agreement_id, customer_id, pickup_branch_id, return_branch_id,
      expected_pickup_at, expected_return_at, total_rental_amount, status, payment_status
    ) VALUES (
      '${agreementId}', '${customerId}', '${branchA}', '${branchA}',
      now() - interval '1 day', now() + interval '2 days', 900000, 'CHECKED_OUT', 'FULLY_PAID'
    );
    INSERT INTO rental_agreement_items (item_id, agreement_id, model_id, vehicle_id, daily_price, rental_days, status) VALUES
      ('${item1}', '${agreementId}', '${modelId}', '${vehicle1}', 150000, 3, 'CHECKED_OUT'),
      ('${item2}', '${agreementId}', '${modelId}', '${vehicle2}', 150000, 3, 'CHECKED_OUT');
  `);
}

describe('Migration trên Postgres thật (PGlite)', () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createMigratedDb();
    await seedTwoVehicleAgreement(db);
  }, 120_000);

  afterAll(async () => {
    await db?.close();
  });

  // Mỗi test chạy trong một transaction rồi hủy, nên các test không ảnh hưởng nhau
  beforeEach(async () => {
    await db.exec('BEGIN');
  });
  afterEach(async () => {
    await db.exec('ROLLBACK');
  });

  const vehicle = async (vehicleId: string) =>
    (
      await db.query<{ status: string; current_branch_id: string }>(
        'SELECT status, current_branch_id FROM vehicles WHERE vehicle_id = $1',
        [vehicleId],
      )
    ).rows[0];

  const insertPolicy = (code: string, branchId: string | null) =>
    db.query(
      `INSERT INTO surcharge_policies (policy_code, policy_name, amount, branch_id) VALUES ($1, $1, 150000, $2)`,
      [code, branchId],
    );

  /** Một ô đặt xe ở trạm A, cùng khung giờ với hợp đồng mẫu. */
  const slotCheck = (remainingSlots: number) => ({
    branch_id: branchA,
    model_id: modelId,
    pickup_at: new Date().toISOString(),
    return_at: new Date(Date.now() + 86_400_000).toISOString(),
    buffer_days: 1,
    quantity: 1,
    remaining_slots: remainingSlots,
    known_agreement_ids: [] as string[],
  });

  const bookLocked = (remainingSlots: number, ops: object[]) =>
    db.query('SELECT fn_create_booking_locked($1::jsonb, $2::jsonb) AS result', [
      JSON.stringify([slotCheck(remainingSlots)]),
      JSON.stringify(ops),
    ]);

  it('xe đã trả trước đó không bị đổi trạng thái khi hợp đồng hoàn tất', async () => {
    // xe 1 đã CHECKED_IN và đang cho khách khác thuê ở trạm B; xe 2 còn ở ngoài
    await db.query(`UPDATE rental_agreement_items SET status = 'CHECKED_IN' WHERE item_id = $1`, [item1]);
    await db.query(`UPDATE vehicles SET status = 'RENTED', current_branch_id = $1 WHERE vehicle_id = $2`, [
      branchB,
      vehicle1,
    ]);
    await db.query(`UPDATE rental_agreements SET status = 'COMPLETED' WHERE agreement_id = $1`, [agreementId]);

    expect(await vehicle(vehicle1)).toMatchObject({ status: 'RENTED', current_branch_id: branchB });
    expect(await vehicle(vehicle2)).toMatchObject({ status: 'CLEANING', current_branch_id: branchA });
  });

  it('lock_version tăng sau mỗi lần sửa, và ghi theo phiên bản cũ bị chặn', async () => {
    const plan = [
      {
        op: 'update',
        table: 'rental_agreements',
        min_rows: 1,
        match: { agreement_id: agreementId, lock_version: 0 },
        values: { note: 'x' },
      },
    ];
    await db.query('SELECT fn_apply_write_plan($1::jsonb)', [JSON.stringify(plan)]);
    await expect(db.query('SELECT fn_apply_write_plan($1::jsonb)', [JSON.stringify(plan)])).rejects.toThrow(
      'WRITE_PLAN_GUARD',
    );
  });

  it('fn_create_booking_locked ghi được khoản chờ hoàn', async () => {
    await bookLocked(5, [
      {
        op: 'insert',
        table: 'payment_transactions',
        values: {
          agreement_id: agreementId,
          branch_id: branchA,
          transaction_type: 'REFUND',
          payment_method: 'BANK_TRANSFER',
          amount: 100000,
          status: 'PENDING',
        },
      },
    ]);
    const { rows: refundRows } = await db.query(
      `SELECT * FROM payment_transactions WHERE transaction_type = 'REFUND' AND status = 'PENDING'`,
    );
    expect(refundRows).toHaveLength(1);
  });

  it('xe đã trả sớm không còn chiếm chỗ khi đặt xe', async () => {
    await db.query(`UPDATE rental_agreement_items SET status = 'CHECKED_IN' WHERE agreement_id = $1`, [agreementId]);
    await expect(
      bookLocked(1, [
        {
          op: 'update',
          table: 'rental_agreements',
          match: { agreement_id: agreementId },
          values: { note: 'đặt xe' },
        },
      ]),
    ).resolves.toBeDefined();
  });

  it('xe còn ở ngoài vẫn chiếm chỗ khi đặt xe', async () => {
    await expect(bookLocked(1, [])).rejects.toThrow('BOOKING_SLOT_TAKEN');
  });

  it('cùng mã biểu phí đặt được giá riêng cho từng trạm, nhưng không trùng trong một trạm', async () => {
    await insertPolicy('HELMET_LOST', null);
    await insertPolicy('HELMET_LOST', branchA);
    await insertPolicy('HELMET_LOST', branchB);
    await expect(insertPolicy('HELMET_LOST', branchA)).rejects.toThrow(/duplicate key/);
  });

  it('không tạo được hai giá chung cho cùng một mã biểu phí', async () => {
    await insertPolicy('HELMET_LOST', null);
    await expect(insertPolicy('HELMET_LOST', null)).rejects.toThrow(/duplicate key/);
  });

  it('công nợ trả trễ có từ trước thành khoản hệ thống tính, các khoản khác giữ ENTERED', async () => {
    await db.query(
      `INSERT INTO receivable_debts (customer_id, agreement_id, debt_type, amount) VALUES
         ($1, $2, 'LATE_RETURN', 150000), ($1, $2, 'DAMAGE_COMPENSATION', 500000)`,
      [customerId, agreementId],
    );
    await db.exec(readMigration('020'));
    const { rows } = await db.query('SELECT debt_type, source FROM receivable_debts ORDER BY debt_type');
    expect(rows).toEqual([
      { debt_type: 'DAMAGE_COMPENSATION', source: 'ENTERED' },
      { debt_type: 'LATE_RETURN', source: 'RULE' },
    ]);
  });

  it('chạy lại 020 không lỗi', async () => {
    await db.exec(readMigration('020'));
  });

  it('khách đọc được hồ sơ của mình nhưng không sửa thẳng được (021)', async () => {
    const userId = '90000000-0000-4000-8000-0000000000a1';
    await db.exec(`
      INSERT INTO auth.users (id) VALUES ('${userId}');
      UPDATE customers SET user_id = '${userId}', is_restricted = true WHERE customer_id = '${customerId}';
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS 'SELECT ''${userId}''::uuid';
      -- Quyền mặc định của Supabase: chỉ còn RLS chặn
      GRANT USAGE ON SCHEMA public, auth TO authenticated;
      GRANT SELECT, UPDATE ON customers TO authenticated;
      SET LOCAL ROLE authenticated;
    `);

    const updated = await db.query(
      `UPDATE customers SET is_restricted = false, kyc_status = 'ORIGINAL_VERIFIED' WHERE user_id = $1`,
      [userId],
    );
    const { rows } = await db.query('SELECT is_restricted FROM customers');

    expect(updated.affectedRows).toBe(0);
    expect(rows).toEqual([{ is_restricted: true }]);
  });

  it('file đồng bộ chứa nguyên văn 019, 020 và 021', () => {
    const syncFile = readSql(join(DATABASE_DIR, 'supabase_sync_and_seed.sql'));
    for (const sql of [readMigration('019'), readMigration('020'), readMigration('021')]) {
      expect(syncFile).toContain(sql.trim());
    }
  });

  it('chạy lại file đồng bộ và dữ liệu mẫu, check_shared_db.sql vẫn đạt mọi dòng migration', async () => {
    await db.exec(readSql(join(DATABASE_DIR, 'supabase_sync_and_seed.sql')));
    await db.exec(readSql(join(DATABASE_DIR, 'seed.sql')));
    const results = await db.exec(readSql(join(DATABASE_DIR, 'check_shared_db.sql')));
    const rows = results[results.length - 1].rows as { hang_muc: string; ok: boolean }[];
    const migrationRows = rows.filter((row) => /^\d{3}/.test(row.hang_muc));

    expect(migrationRows.some((row) => row.hang_muc.startsWith('021'))).toBe(true);
    expect(migrationRows.filter((row) => !row.ok)).toEqual([]);
  });
});
