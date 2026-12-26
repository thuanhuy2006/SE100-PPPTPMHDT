/**
 * [BE3-20] Tạo tài khoản MANAGER và STAFF cho 3 chi nhánh mẫu trên Supabase chung.
 *
 *   npm run seed:accounts --workspace=Backend              # chỉ xem sẽ tạo gì
 *   npm run seed:accounts --workspace=Backend -- --apply   # tạo thật
 *
 * Cần SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY trong .env và biến DEMO_ACCOUNT_PASSWORD (tối thiểu 8 ký tự).
 * Chạy lại an toàn: tài khoản đã có trong bảng staffs thì bỏ qua. Script không in mật khẩu hay khóa.
 */
const path = require('path');

const BRANCHES = [
  ['10000000-0000-4000-8000-000000000001', 'benxe', 'Trạm Bến xe'],
  ['10000000-0000-4000-8000-000000000002', 'chodem', 'Trạm Chợ Đêm'],
  ['10000000-0000-4000-8000-000000000003', 'tuyenlam', 'Trạm Hồ Tuyền Lâm'],
];

const ACCOUNTS = BRANCHES.flatMap(([branch_id, slug, name], i) => [
  { branch_id, role: 'MANAGER', email: `manager.${slug}@motogo.vn`, full_name: `Quản lý ${name}`, phone: `090000010${i + 1}` },
  { branch_id, role: 'STAFF', email: `staff.${slug}@motogo.vn`, full_name: `Nhân viên ${name}`, phone: `090000020${i + 1}` },
]);

const REQUIRED_ENV = {
  'VNPAY sandbox': ['VNP_TMN_CODE', 'VNP_HASH_SECRET', 'VNP_URL', 'VNP_RETURN_URL'],
  'SMTP gửi OTP': ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS'],
};

async function seedAccounts(client, { apply, password, log = console.log }) {
  const { data: branches, error: branchErr } = await client
    .from('branches')
    .select('branch_id')
    .in('branch_id', BRANCHES.map(([id]) => id));
  if (branchErr) throw new Error(`Không đọc được bảng branches: ${branchErr.message}`);
  if (branches.length < BRANCHES.length) {
    throw new Error('Chưa đủ 3 chi nhánh mẫu. Chạy Database/supabase_sync_and_seed.sql trước.');
  }

  const { data: staffs, error: staffErr } = await client
    .from('staffs')
    .select('email')
    .in('email', ACCOUNTS.map((a) => a.email));
  if (staffErr) throw new Error(`Không đọc được bảng staffs: ${staffErr.message}`);
  const existing = new Set(staffs.map((s) => s.email));

  let failed = 0;
  for (const account of ACCOUNTS) {
    const label = `${account.role.padEnd(7)} ${account.email}`;
    if (existing.has(account.email)) {
      log(`= đã có   ${label}`);
      continue;
    }
    if (!apply) {
      log(`+ sẽ tạo  ${label}`);
      continue;
    }

    const { data: auth, error: authErr } = await client.auth.admin.createUser({
      email: account.email,
      password,
      email_confirm: true,
      user_metadata: { full_name: account.full_name, phone: account.phone },
    });
    if (authErr || !auth?.user) {
      failed += 1;
      log(`! lỗi     ${label}: ${authErr?.message || 'không tạo được tài khoản đăng nhập'}`);
      continue;
    }

    const { error: insertErr } = await client
      .from('staffs')
      .insert([{ ...account, user_id: auth.user.id, status: 'ACTIVE' }]);
    if (insertErr) {
      failed += 1;
      await client.auth.admin.deleteUser(auth.user.id);
      log(`! lỗi     ${label}: ${insertErr.message}`);
      continue;
    }
    log(`+ đã tạo  ${label}`);
  }
  return failed;
}

async function main() {
  const dotenv = require('dotenv');
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  dotenv.config({ path: path.resolve(__dirname, '../../.env') });

  for (const [name, keys] of Object.entries(REQUIRED_ENV)) {
    const missing = keys.filter((k) => !process.env[k]);
    console.log(missing.length ? `[thiếu] ${name}: ${missing.join(', ')}` : `[đủ]    ${name}`);
  }

  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, DEMO_ACCOUNT_PASSWORD } = process.env;
  if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error('Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY trong .env');
  }
  const apply = process.argv.includes('--apply');
  if (apply && (DEMO_ACCOUNT_PASSWORD || '').length < 8) {
    throw new Error('Đặt DEMO_ACCOUNT_PASSWORD (tối thiểu 8 ký tự) trong .env trước khi dùng --apply');
  }

  const { createClient } = require('@supabase/supabase-js');
  const client = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const failed = await seedAccounts(client, { apply, password: DEMO_ACCOUNT_PASSWORD });
  if (!apply) console.log('Chưa ghi gì. Thêm --apply để tạo thật.');
  if (failed) process.exitCode = 1;
}

module.exports = { seedAccounts, ACCOUNTS };

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exitCode = 1;
  });
}
