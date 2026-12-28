// Edge Function gửi email OTP qua Gmail (cổng 465), dùng khi host của Backend chặn SMTP (vd. Render Free).
// Secrets cần đặt trên Supabase: GMAIL_USER, GMAIL_APP_PASSWORD. Deploy với verify_jwt = false vì
// function tự kiểm tra người gọi: chỉ nhận khóa service_role / secret của project (Backend đang giữ).
import nodemailer from 'npm:nodemailer@6.9.16';

function serverKeys(): string[] {
  let secretKeys: string[] = [];
  try {
    secretKeys = Object.values(JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}'));
  } catch {
    // Project chưa có khóa kiểu mới
  }
  return [Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '', ...secretKeys].filter(Boolean);
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return Response.json({ error: 'Method not allowed' }, { status: 405 });
  if (!serverKeys().includes(req.headers.get('apikey') ?? '')) {
    return Response.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { to, subject, text } = await req.json().catch(() => ({}));
  if (![to, subject, text].every((v) => typeof v === 'string' && v.length > 0)) {
    return Response.json({ error: 'Thiếu to, subject hoặc text' }, { status: 400 });
  }

  const user = Deno.env.get('GMAIL_USER');
  const pass = Deno.env.get('GMAIL_APP_PASSWORD');
  if (!user || !pass) {
    return Response.json({ error: 'Chưa đặt secret GMAIL_USER / GMAIL_APP_PASSWORD' }, { status: 503 });
  }

  try {
    await nodemailer
      .createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
      .sendMail({ from: { name: 'Motogo', address: user }, to, subject, text });
    return Response.json({ ok: true });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
});
