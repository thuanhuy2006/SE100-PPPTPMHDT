/**
 * @jest-environment ../test/pglite-environment.cjs
 */
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import type { PGlite } from '@electric-sql/pglite';
import { DUPLICATE_MESSAGES } from './supabase/duplicate-error';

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

  it('các ràng buộc trùng có câu báo tiếng Việt đều có thật trong database', async () => {
    const names = Object.keys(DUPLICATE_MESSAGES).sort();
    const { rows } = await db.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE contype = 'u' AND conname = ANY($1)`,
      [names],
    );
    expect(rows.map((r) => r.conname).sort()).toEqual(names);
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

  describe('021 cấu hình và nhật ký', () => {
    const auditOp = (values: object = {}) => ({
      op: 'insert',
      table: 'audit_logs',
      values: { actor_name: 'Admin', actor_role: 'ADMIN', action: 'UPDATE_SETTINGS', entity_type: 'SETTINGS', ...values },
    });
    const settingsOp = (match: object, values: object) => ({
      op: 'update',
      table: 'system_settings',
      match: { settings_id: 1, ...match },
      min_rows: 1,
      values,
    });
    const applyPlan = (ops: object[]) => db.query('SELECT fn_apply_write_plan($1::jsonb)', [JSON.stringify(ops)]);
    const settings = async () =>
      (await db.query<Record<string, unknown>>('SELECT * FROM system_settings')).rows;

    it('có sẵn một dòng cấu hình với giá trị mặc định của đặc tả mục 12.2', async () => {
      const rows = await settings();
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        deposit_rate_percent: 30,
        booking_hold_minutes: 15,
        buffer_days: 1,
        late_grace_hours: 2,
        overdue_incident_hours: 24,
        debt_due_days: 7,
        traffic_fine_processing_fee: 0,
      });
    });

    it('không thêm được dòng cấu hình thứ hai', async () => {
      await expect(db.query('INSERT INTO system_settings (settings_id) VALUES (2)')).rejects.toThrow(/check constraint/);
    });

    it.each([
      ['deposit_rate_percent', 0],
      ['deposit_rate_percent', 101],
      ['booking_hold_minutes', 4],
      ['buffer_days', -1],
      ['late_grace_hours', 25],
      ['overdue_incident_hours', 0],
      ['debt_due_days', 0],
      ['traffic_fine_processing_fee', -1],
    ])('từ chối %s = %d', async (column, value) => {
      await expect(db.query(`UPDATE system_settings SET ${column} = $1`, [value])).rejects.toThrow(/check constraint/);
    });

    it('đổi cấu hình và nhật ký ghi cùng nhau', async () => {
      await applyPlan([
        settingsOp({ debt_due_days: 7 }, { debt_due_days: 10 }),
        auditOp({ before_data: { debt_due_days: 7 }, after_data: { debt_due_days: 10 } }),
      ]);
      expect((await settings())[0].debt_due_days).toBe(10);
      const { rows } = await db.query('SELECT actor_name, before_data, after_data FROM audit_logs');
      expect(rows).toEqual([
        { actor_name: 'Admin', before_data: { debt_due_days: 7 }, after_data: { debt_due_days: 10 } },
      ]);
    });

    it('nhật ký ghi lỗi thì thao tác đi kèm cũng bị hủy', async () => {
      await db.exec('SAVEPOINT truoc_khi_ghi');
      await expect(
        applyPlan([settingsOp({}, { debt_due_days: 10 }), auditOp({ action: null })]),
      ).rejects.toThrow(/null value/);
      await db.exec('ROLLBACK TO truoc_khi_ghi');
      expect((await settings())[0].debt_due_days).toBe(7);
    });

    it('sửa theo giá trị cũ đã bị người khác đổi thì bị chặn', async () => {
      await applyPlan([settingsOp({ debt_due_days: 7 }, { debt_due_days: 10 })]);
      await expect(applyPlan([settingsOp({ debt_due_days: 7 }, { debt_due_days: 14 })])).rejects.toThrow(
        'WRITE_PLAN_GUARD',
      );
    });

    it('backend chỉ thêm và đọc được nhật ký; người dùng web không đọc được hai bảng', async () => {
      const can = async (role: string, table: string, privilege: string) =>
        (
          await db.query<{ ok: boolean }>('SELECT has_table_privilege($1, $2, $3) AS ok', [role, table, privilege])
        ).rows[0].ok;

      expect(await can('service_role', 'audit_logs', 'INSERT')).toBe(true);
      expect(await can('service_role', 'audit_logs', 'SELECT')).toBe(true);
      for (const privilege of ['UPDATE', 'DELETE', 'TRUNCATE']) {
        expect(await can('service_role', 'audit_logs', privilege)).toBe(false);
      }
      for (const role of ['anon', 'authenticated']) {
        expect(await can(role, 'audit_logs', 'SELECT')).toBe(false);
        expect(await can(role, 'system_settings', 'SELECT')).toBe(false);
      }
    });

    it('thu lại quyền sửa, xóa nhật ký mà Supabase cấp sẵn cho service_role', async () => {
      await db.exec('GRANT ALL ON audit_logs, system_settings TO service_role, anon');
      await db.exec(readMigration('021'));
      const { rows } = await db.query(
        `SELECT has_table_privilege('service_role', 'audit_logs', 'DELETE') AS xoa,
                has_table_privilege('anon', 'audit_logs', 'SELECT') AS web_doc,
                has_table_privilege('anon', 'system_settings', 'SELECT') AS web_doc_cau_hinh`,
      );
      expect(rows[0]).toEqual({ xoa: false, web_doc: false, web_doc_cau_hinh: false });
    });

    it('hợp đồng đã có nhận ân hạn 2 giờ, khách có cột ngày hết hạn hộ chiếu', async () => {
      const { rows } = await db.query('SELECT late_grace_hours FROM rental_agreements WHERE agreement_id = $1', [
        agreementId,
      ]);
      expect(rows[0]).toEqual({ late_grace_hours: 2 });
      await db.query(`UPDATE customers SET id_expiry_date = '2030-01-01' WHERE customer_id = $1`, [customerId]);
    });

    it('nối khoản bồi thường mất xe đã có với biên bản, không nối khoản bồi thường khác', async () => {
      const lostIncident = '90000000-0000-4000-8000-0000000000a1';
      await db.exec(`
        INSERT INTO incident_reports (incident_id, agreement_id, item_id, description, fault_party, status, resolution_type, compensation_amount)
          VALUES ('${lostIncident}', '${agreementId}', '${item1}', 'Mất xe', 'CUSTOMER', 'RESOLVED', 'VEHICLE_LOST', 25000000);
        INSERT INTO receivable_debts (customer_id, agreement_id, item_id, debt_type, amount) VALUES
          ('${customerId}', '${agreementId}', '${item1}', 'DAMAGE_COMPENSATION', 25000000),
          ('${customerId}', '${agreementId}', '${item1}', 'DAMAGE_COMPENSATION', 300000),
          ('${customerId}', '${agreementId}', '${item2}', 'DAMAGE_COMPENSATION', 25000000),
          ('${customerId}', '${agreementId}', '${item1}', 'LATE_RETURN', 25000000);
      `);
      await db.exec(readMigration('021'));
      const { rows } = await db.query(
        'SELECT item_id, debt_type, amount::int AS amount FROM receivable_debts WHERE incident_id = $1',
        [lostIncident],
      );
      expect(rows).toEqual([{ item_id: item1, debt_type: 'DAMAGE_COMPENSATION', amount: 25000000 }]);
    });

    it('chạy lại 021 không lỗi và không đè cấu hình đã đổi', async () => {
      await db.query('UPDATE system_settings SET deposit_rate_percent = 40');
      await db.exec(readMigration('021'));
      const rows = await settings();
      expect(rows).toHaveLength(1);
      expect(rows[0].deposit_rate_percent).toBe(40);
    });
  });

  it('khách đọc được hồ sơ của mình nhưng không sửa thẳng được (022)', async () => {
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

  it('file đồng bộ chứa nguyên văn 019 đến 024', () => {
    const syncFile = readSql(join(DATABASE_DIR, 'supabase_sync_and_seed.sql'));
    for (const sql of ['019', '020', '021', '022', '023', '024'].map(readMigration)) {
      expect(syncFile).toContain(sql.trim());
    }
  });

  it('chạy lại file đồng bộ và dữ liệu mẫu, check_shared_db.sql vẫn đạt mọi dòng migration', async () => {
    await db.exec(readSql(join(DATABASE_DIR, 'supabase_sync_and_seed.sql')));
    await db.exec(readSql(join(DATABASE_DIR, 'seed.sql')));
    const results = await db.exec(readSql(join(DATABASE_DIR, 'check_shared_db.sql')));
    const rows = results[results.length - 1].rows as { hang_muc: string; ok: boolean }[];
    const migrationRows = rows.filter((row) => /^\d{3}/.test(row.hang_muc));

    expect(migrationRows.some((row) => row.hang_muc.startsWith('020'))).toBe(true);
    expect(migrationRows.some((row) => row.hang_muc.startsWith('021'))).toBe(true);
    expect(migrationRows.some((row) => row.hang_muc.startsWith('022'))).toBe(true);
    expect(migrationRows.some((row) => row.hang_muc.startsWith('023'))).toBe(true);
    expect(migrationRows.some((row) => row.hang_muc.startsWith('024'))).toBe(true);
    expect(migrationRows.filter((row) => !row.ok)).toEqual([]);
  });

  it('dữ liệu mẫu cho buổi báo cáo khớp tiền, và chạy lại không nhân đôi', async () => {
    const demoSql = readSql(join(DATABASE_DIR, 'demo_data.sql'));
    const totals = async () =>
      (
        await db.query(`
          SELECT count(*)::int AS don,
                 (SELECT count(*)::int FROM payment_transactions WHERE transaction_id::text LIKE 'd0000000-%') AS giao_dich,
                 count(*) FILTER (WHERE a.total_rental_amount - a.remaining_amount <> (
                   SELECT sum(p.amount) FROM payment_transactions p
                   WHERE p.agreement_id = a.agreement_id AND p.transaction_type <> 'SURCHARGE'))::int AS lech_tien,
                 (SELECT count(*)::int FROM vehicles WHERE status = 'RENTED' AND license_plate = '49-B1 999.99') AS dang_thue,
                 (SELECT count(*)::int FROM vehicle_gps WHERE gps_status = 'SIGNAL_LOST') AS mat_tin_hieu
          FROM rental_agreements a WHERE a.agreement_id::text LIKE 'd0000000-%'`)
      ).rows[0];
    const expected = { don: 10, giao_dich: 20, lech_tien: 0, dang_thue: 1, mat_tin_hieu: 0 };

    // Dữ liệu của test trước đã được hoàn tác, nên nạp lại xe và trạm mẫu
    await db.exec(readSql(join(DATABASE_DIR, 'seed.sql')));
    await db.exec(demoSql);
    expect(await totals()).toEqual(expected);
    await db.exec(demoSql);
    expect(await totals()).toEqual(expected);
  });
});
