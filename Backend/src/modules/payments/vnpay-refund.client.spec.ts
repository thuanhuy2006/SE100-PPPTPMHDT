import * as crypto from 'crypto';
import * as http from 'http';
import { AddressInfo } from 'net';
import { requestVnPayRefund } from './vnpay-refund.client';

const SECRET = 'TEST_SECRET';
// Chữ ký tính riêng trong test, không dùng lại hàm của sản phẩm
const hmac = (parts: any[]) =>
  crypto.createHmac('sha512', SECRET).update(parts.map((p) => p ?? '').join('|'), 'utf8').digest('hex');

const reply = (over: Record<string, any> = {}) => {
  const body: Record<string, any> = {
    vnp_ResponseId: 'res-1',
    vnp_Command: 'refund',
    vnp_ResponseCode: '00',
    vnp_Message: 'Yêu cầu thành công',
    vnp_TmnCode: 'TESTCODE',
    vnp_TxnRef: 'pay-1',
    vnp_Amount: '15000000',
    vnp_BankCode: 'NCB',
    vnp_PayDate: '20261228100000',
    vnp_TransactionNo: '14999',
    vnp_TransactionType: '02',
    vnp_TransactionStatus: '05',
    vnp_OrderInfo: 'Refund_ref1',
    ...over,
  };
  const order = [
    'vnp_ResponseId', 'vnp_Command', 'vnp_ResponseCode', 'vnp_Message', 'vnp_TmnCode', 'vnp_TxnRef', 'vnp_Amount',
    'vnp_BankCode', 'vnp_PayDate', 'vnp_TransactionNo', 'vnp_TransactionType', 'vnp_TransactionStatus', 'vnp_OrderInfo',
  ];
  return { ...body, vnp_SecureHash: hmac(order.map((k) => body[k])) };
};

describe('[NV-03] requestVnPayRefund: gọi API hoàn tiền VNPAY', () => {
  let server: http.Server;
  let apiUrl: string;
  let received: any[];
  let answer: (res: http.ServerResponse) => void;

  beforeAll((done) => {
    server = http.createServer((req, res) => {
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        received.push({ method: req.method, type: req.headers['content-type'], body: JSON.parse(raw) });
        answer(res);
      });
    });
    server.listen(0, '127.0.0.1', () => {
      apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/transaction`;
      done();
    });
  });
  afterAll((done) => {
    server.closeAllConnections();
    server.close(done);
  });
  beforeEach(() => {
    received = [];
    answer = (res) => res.end(JSON.stringify(reply()));
  });

  const send = (over: Record<string, any> = {}, timeoutMs = 2000) =>
    requestVnPayRefund(
      { apiUrl, tmnCode: 'TESTCODE', secretKey: SECRET, timeoutMs },
      {
        txnRef: 'pay-1',
        amount: 150000,
        sourceAmount: 150000,
        transactionNo: '14000',
        transactionDate: '20261227090000',
        createdBy: 'staff-1',
        ipAddr: '10.0.0.5',
        orderInfo: 'Refund_ref1',
        now: new Date('2026-12-28T03:00:00Z'),
        ...over,
      },
    );

  it('gửi JSON đủ trường, ký đúng thứ tự trong tài liệu VNPAY', async () => {
    await send();
    expect(received).toHaveLength(1);
    const { method, type, body } = received[0];
    expect([method, type]).toEqual(['POST', 'application/json']);
    expect(body).toMatchObject({
      vnp_Version: '2.1.0',
      vnp_Command: 'refund',
      vnp_TmnCode: 'TESTCODE',
      vnp_TransactionType: '02',
      vnp_TxnRef: 'pay-1',
      vnp_Amount: '15000000',
      vnp_TransactionNo: '14000',
      vnp_TransactionDate: '20261227090000',
      vnp_CreateBy: 'staff-1',
      vnp_CreateDate: '20261228100000',
      vnp_IpAddr: '10.0.0.5',
      vnp_OrderInfo: 'Refund_ref1',
    });
    expect(body.vnp_RequestId).toMatch(/^[0-9a-f]{32}$/);
    expect(body.vnp_SecureHash).toBe(
      hmac([
        body.vnp_RequestId, '2.1.0', 'refund', 'TESTCODE', '02', 'pay-1', '15000000', '14000', '20261227090000',
        'staff-1', '20261228100000', '10.0.0.5', 'Refund_ref1',
      ]),
    );
  });

  it('hoàn một phần khoản gốc thì dùng loại 03, và mỗi lần gửi có mã yêu cầu riêng', async () => {
    await send({ amount: 50000 });
    await send({ amount: 50000 });
    expect(received.map((r) => [r.body.vnp_TransactionType, r.body.vnp_Amount])).toEqual([['03', '5000000'], ['03', '5000000']]);
    expect(received[0].body.vnp_RequestId).not.toBe(received[1].body.vnp_RequestId);
  });

  it.each([
    ['00', '05', 'SUCCESS'],
    ['00', '00', 'SUCCESS'],
    ['00', '02', 'REJECTED'],
    ['00', '09', 'REJECTED'],
    ['94', '05', 'PROCESSING'],
    ['91', '', 'REJECTED'],
    ['95', '', 'REJECTED'],
    ['99', '', 'REJECTED'],
  ])('mã %s, trạng thái %s -> %s', async (vnp_ResponseCode, vnp_TransactionStatus, outcome) => {
    answer = (res) => res.end(JSON.stringify(reply({ vnp_ResponseCode, vnp_TransactionStatus, vnp_Message: 'Lý do' })));
    const res = await send();
    expect(res.outcome).toBe(outcome);
    if (outcome === 'SUCCESS') expect(res.transactionNo).toBe('14999');
    if (outcome === 'REJECTED') expect(res.message).toContain('Lý do');
  });

  it('sai chữ ký, thiếu chữ ký, không phải JSON, quá giờ, không kết nối được -> chưa rõ kết quả', async () => {
    answer = (res) => res.end(JSON.stringify({ ...reply(), vnp_Amount: '1' }));
    expect((await send()).outcome).toBe('UNKNOWN');
    answer = (res) => res.end(JSON.stringify({ vnp_ResponseCode: '00' }));
    expect((await send()).outcome).toBe('UNKNOWN');
    answer = (res) => res.end('null');
    expect((await send()).outcome).toBe('UNKNOWN');
    answer = (res) => res.writeHead(502).end('<html>Bad gateway</html>');
    expect((await send()).outcome).toBe('UNKNOWN');
    answer = () => undefined;
    expect((await send({}, 100)).outcome).toBe('UNKNOWN');
    const down = await requestVnPayRefund(
      { apiUrl: 'http://127.0.0.1:1/none', tmnCode: 'TESTCODE', secretKey: SECRET },
      { txnRef: 'pay-1', amount: 1000, sourceAmount: 1000, transactionDate: '20261227090000', createdBy: 's', ipAddr: '1.1.1.1', orderInfo: 'x' },
    );
    expect(down.outcome).toBe('UNKNOWN');
  });
});
