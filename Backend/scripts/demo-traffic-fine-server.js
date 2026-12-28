/**
 * [BE2-26] Nguồn dữ liệu phạt nguội mẫu (chỉ bật thủ công khi demo).
 *
 * Cách dùng:
 *   node Backend/scripts/demo-traffic-fine-server.js
 * Sau đó đặt biến môi trường trong `.env` ở thư mục gốc:
 *   TRAFFIC_FINE_API_URL=http://localhost:5055/violations
 *
 * Mặc định không xe nào có vi phạm. Muốn trình diễn vi phạm thì khai báo biển số qua
 * `DEMO_FINE_PLATES` (cách nhau bằng dấu phẩy); mỗi biển số có 1 vi phạm cách đây 2 giờ.
 * Khoản nợ sinh ra là dòng thật trong database mà backend đang kết nối.
 */
const http = require('http');

const PORT = Number(process.env.DEMO_TRAFFIC_FINE_PORT || 5055);
const DEFAULT_FINE_AMOUNT = Number(process.env.DEMO_FINE_AMOUNT || 800000);
const configuredPlates = (process.env.DEMO_FINE_PLATES || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${PORT}`);
  if (url.pathname !== '/violations') {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ message: 'Not Found' }));
    return;
  }

  const plate = (url.searchParams.get('license_plate') || '').trim();
  const shouldEmit = configuredPlates.includes(plate);

  const violatedAt =
    process.env.DEMO_FINE_VIOLATED_AT ||
    new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const dayKey = violatedAt.slice(0, 10).replace(/-/g, '');

  const data = shouldEmit
    ? [
        {
          violation_code: `DEMO-CSGT-${plate.replace(/[^A-Z0-9]/gi, '')}-${dayKey}`,
          license_plate: plate,
          violated_at: violatedAt,
          fine_amount: DEFAULT_FINE_AMOUNT,
          location: 'Demo CSGT - Nút giao Hàng Xanh, TP.HCM',
          evidence_url: `https://example.com/demo-traffic-fines/${encodeURIComponent(plate)}.jpg`,
        },
      ]
    : [];

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ data }));
});

server.listen(PORT, () => {
  console.log(
    `[BE2-26] Demo Traffic Fine API running at http://localhost:${server.address().port}/violations`,
  );
});
