import { REFUND_OUTCOMES, RefundOutcome, TEST_CARDS, TEST_OTP, TestCard, VnPayParams } from './vnpay-mock.service';

const HTML_ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (value: unknown): string => String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);

const layout = (body: string): string => `<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Cổng thanh toán mô phỏng</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; padding: 24px 16px; font: 15px/1.5 system-ui, sans-serif; color: #1e293b; background: #f1f5f9; }
  main { max-width: 460px; margin: 0 auto; padding: 24px; background: #fff; border: 1px solid #e2e8f0; border-radius: 12px; }
  h1 { margin: 0 0 4px; font-size: 19px; }
  .notice { margin: 0 0 20px; padding: 8px 12px; border-radius: 8px; background: #fef3c7; color: #78350f; font-size: 14px; }
  .error { margin: 0 0 16px; padding: 8px 12px; border-radius: 8px; background: #ffe4e6; color: #9f1239; }
  dl { display: grid; grid-template-columns: auto 1fr; gap: 4px 16px; margin: 0 0 20px; }
  dt { color: #64748b; }
  dd { margin: 0; text-align: right; overflow-wrap: anywhere; }
  dd.amount { font-size: 20px; font-weight: 700; }
  label { display: block; margin-bottom: 14px; font-weight: 600; }
  input[type=text], select { display: block; width: 100%; margin-top: 4px; padding: 10px 12px; font: inherit; border: 1px solid #94a3b8; border-radius: 8px; background: #fff; }
  label.choice { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; font-weight: 400; }
  button { width: 100%; min-height: 44px; margin-top: 8px; font: inherit; font-weight: 600; border: 1px solid #1d4ed8; border-radius: 8px; background: #1d4ed8; color: #fff; cursor: pointer; }
  button.plain { border-color: #cbd5e1; background: #fff; color: #334155; }
  button.card { display: flex; justify-content: space-between; gap: 12px; padding: 8px 12px; text-align: left; font-weight: 400; font-size: 14px; }
  button.card b { white-space: nowrap; }
  h2 { margin: 24px 0 0; font-size: 15px; }
  :focus-visible { outline: 3px solid #93c5fd; outline-offset: 1px; }
</style>
</head>
<body>
<main>
<h1>Cổng thanh toán mô phỏng</h1>
<p class="notice">Đây không phải VNPAY. Chỉ dùng tài khoản thử, không nhập thẻ thật.</p>
${body}
</main>
</body>
</html>`;

const errorBox = (error?: string) => (error ? `<p class="error" role="alert">${esc(error)}</p>` : '');

const orderInfo = (params: VnPayParams) => `<dl>
<dt>Nội dung</dt><dd>${esc(params.vnp_OrderInfo)}</dd>
<dt>Số tiền</dt><dd class="amount">${esc((Number(params.vnp_Amount) / 100).toLocaleString('vi-VN'))} đ</dd>
</dl>`;

export const messagePage = (title: string, message: string): string =>
  layout(`<h2>${esc(title)}</h2><p>${esc(message)}</p>`);

export const cardPage = (params: VnPayParams, link: string, error?: string): string =>
  layout(`${orderInfo(params)}
${errorBox(error)}
<form method="post" action="pay">
<input type="hidden" name="link" value="${esc(link)}">
<label>Ngân hàng<select name="bank"><option>Ngân hàng thử nghiệm</option></select></label>
<label>Số thẻ<input type="text" id="card_number" name="card_number" inputmode="numeric" autocomplete="off" required></label>
<label>Tên chủ thẻ<input type="text" id="card_name" name="card_name" autocomplete="off" required></label>
<button name="action" value="pay">Thanh toán</button>
<button class="plain" name="action" value="cancel" formnovalidate>Hủy giao dịch</button>
</form>
<h2>Tài khoản thử, bấm để điền</h2>
${TEST_CARDS.map(
  (card) => `<button type="button" class="plain card" data-card="${esc(card.number)}"><b>${esc(card.number)}</b><span>${esc(card.label)}</span></button>`,
).join('\n')}
<script>
document.querySelectorAll('[data-card]').forEach(function (button) {
  button.addEventListener('click', function () {
    document.getElementById('card_number').value = button.dataset.card;
    document.getElementById('card_name').value = 'NGUYEN VAN A';
  });
});
</script>`);

export const otpPage = (params: VnPayParams, link: string, card: TestCard, error?: string): string =>
  layout(`${orderInfo(params)}
${errorBox(error)}
<form method="post" action="otp">
<input type="hidden" name="link" value="${esc(link)}">
<input type="hidden" name="card_number" value="${esc(card.number)}">
<label>Mã OTP (mã thử: ${TEST_OTP})<input type="text" name="otp" inputmode="numeric" autocomplete="off" required autofocus></label>
<button>Xác nhận</button>
</form>
<form method="post" action="pay">
<input type="hidden" name="link" value="${esc(link)}">
<button class="plain" name="action" value="cancel">Hủy giao dịch</button>
</form>`);

export const settingsPage = (action: string, current: RefundOutcome): string =>
  layout(`<h2>Khi quản lý bấm hoàn tiền, cổng này sẽ trả lời:</h2>
<form method="post" action="${esc(action)}">
${(Object.keys(REFUND_OUTCOMES) as RefundOutcome[])
  .map(
    (key) =>
      `<label class="choice"><input type="radio" name="outcome" value="${key}"${key === current ? ' checked' : ''}>${REFUND_OUTCOMES[key]}</label>`,
  )
  .join('\n')}
<button>Lưu</button>
</form>`);
