import { ChildProcess, spawn } from 'child_process';
import { join } from 'path';
import { HttpTrafficFineAdapter } from './traffic-fine.service';

/** Chạy đúng chương trình dùng khi demo, để mặc định "không vi phạm" không bị đổi mà không ai biết. */
describe('demo-traffic-fine-server', () => {
  let server: ChildProcess | undefined;

  const start = (env: Record<string, string>) =>
    new Promise<HttpTrafficFineAdapter>((resolve, reject) => {
      const child = spawn(process.execPath, [join(__dirname, '../../../scripts/demo-traffic-fine-server.js')], {
        env: { ...process.env, DEMO_FINE_PLATES: '', DEMO_TRAFFIC_FINE_PORT: '0', ...env },
      });
      server = child;
      child.once('error', reject);
      child.stderr.once('data', (text) => reject(new Error(String(text))));
      child.stdout.once('data', (text) => {
        const url = /http:\/\/\S+/.exec(String(text))?.[0];
        if (url) resolve(new HttpTrafficFineAdapter(url));
        else reject(new Error(`Không thấy địa chỉ trong: ${text}`));
      });
    });

  afterEach(
    () =>
      new Promise<void>((done) => {
        if (!server || server.exitCode !== null) return done();
        server.once('exit', () => done());
        server.kill();
      }),
  );

  it('không cấu hình gì thì không xe nào có vi phạm', async () => {
    const source = await start({});
    await expect(source.fetchViolations(['59X1-123.45', '49B1-666.66'])).resolves.toEqual([]);
  });

  it('chỉ trả vi phạm cho biển số được khai báo', async () => {
    const source = await start({ DEMO_FINE_PLATES: '59X1-123.45', DEMO_FINE_AMOUNT: '650000' });
    const violations = await source.fetchViolations(['59X1-123.45', '49B1-666.66']);
    expect(violations).toEqual([expect.objectContaining({ license_plate: '59X1-123.45', fine_amount: 650000 })]);
  });
});
