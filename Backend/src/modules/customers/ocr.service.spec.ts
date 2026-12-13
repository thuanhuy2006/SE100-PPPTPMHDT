import { ConfigService } from '@nestjs/config';
import {
  downloadOcrImage,
  FptAiOcrProvider,
  HttpOcrProvider,
  isPublicIpAddress,
  normalizeLicenseClass,
  normalizeOcrDate,
  OcrProvider,
  OcrService,
  TesseractOcrProvider,
} from './ocr.service';

function makeConfigService(values: Record<string, string | undefined> = {}): ConfigService {
  return {
    get: jest.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

describe('OcrService (BE3-06)', () => {
  describe('normalizeOcrDate', () => {
    it('normalizes DD/MM/YYYY, DD-MM-YYYY, YYYY-MM-DD, and DD MMM YYYY into YYYY-MM-DD', () => {
      expect(normalizeOcrDate('15/08/1998')).toBe('1998-08-15');
      expect(normalizeOcrDate('5-3-2001')).toBe('2001-03-05');
      expect(normalizeOcrDate('2025.12.31')).toBe('2025-12-31');
      expect(normalizeOcrDate('2024-06-01')).toBe('2024-06-01');
      expect(normalizeOcrDate('09 SEP 2030')).toBe('2030-09-09');
    });

    it('returns null for unlimited or invalid calendar dates', () => {
      expect(normalizeOcrDate('Không thời hạn')).toBeNull();
      expect(normalizeOcrDate('31/02/2020')).toBeNull();
      expect(normalizeOcrDate('99/99/1999')).toBeNull();
      expect(normalizeOcrDate('')).toBeNull();
    });
  });

  describe('normalizeLicenseClass', () => {
    it('normalizes A1, A, A2, and INTERNATIONAL variants', () => {
      expect(normalizeLicenseClass('A1')).toBe('A1');
      expect(normalizeLicenseClass('Hạng: A2')).toBe('A2');
      expect(normalizeLicenseClass('Class A')).toBe('A');
      expect(normalizeLicenseClass('IDP Quốc tế')).toBe('INTERNATIONAL');
      expect(normalizeLicenseClass('B2')).toBeNull();
    });
  });

  describe('extractDocument across CCCD, PASSPORT, DRIVER_LICENSE', () => {
    it('extracts structured CCCD fields with normalized YYYY-MM-DD dates', async () => {
      const service = new OcrService(makeConfigService());
      const res = await service.extractDocument({
        document_type: 'CCCD',
        raw_text: [
          'Số / No.: 079201001234',
          'Họ và tên: NGUYEN VAN AN',
          'Ngày sinh: 15/08/1998',
          'Quốc tịch: Việt Nam',
          'Nơi thường trú: 12 Trần Phú, Đà Lạt',
          'Có giá trị đến: 15/08/2038',
        ].join('\n'),
      });

      expect(res.success).toBe(true);
      expect(res.document_type).toBe('CCCD');
      expect(res.id_number).toBe('079201001234');
      expect(res.full_name).toBe('NGUYEN VAN AN');
      expect(res.date_of_birth).toBe('1998-08-15');
      expect(res.nationality).toBe('Việt Nam');
      expect(res.expiry_date).toBe('2038-08-15');
      expect(res.confidence).toBeGreaterThanOrEqual(0.6);
      expect(res.warning).toBeNull();
    });

    it('extracts PASSPORT fields including English date format', async () => {
      const service = new OcrService(makeConfigService());
      const res = await service.extractDocument({
        document_type: 'PASSPORT',
        raw_text: [
          'Passport No.: C1234567',
          'Full name: JOHN SMITH',
          'Date of birth: 12 MAY 1995',
          'Nationality: USA',
          'Date of issue: 01 JAN 2022',
          'Date of expiry: 01 JAN 2032',
        ].join('\n'),
      });

      expect(res.success).toBe(true);
      expect(res.id_number).toBe('C1234567');
      expect(res.full_name).toBe('JOHN SMITH');
      expect(res.date_of_birth).toBe('1995-05-12');
      expect(res.nationality).toBe('USA');
      expect(res.issue_date).toBe('2022-01-01');
      expect(res.expiry_date).toBe('2032-01-01');
    });

    it('extracts DRIVER_LICENSE fields and normalizes license_class', async () => {
      const service = new OcrService(makeConfigService());
      const res = await service.extractDocument({
        document_type: 'DRIVER_LICENSE',
        raw_text: [
          'Số GPLX: 790198004567',
          'Họ và tên: TRAN THI BINH',
          'Ngày sinh: 20/11/1999',
          'Hạng: A2',
          'Ngày cấp: 10/01/2025',
          'Có giá trị đến: Không thời hạn',
        ].join('\n'),
      });

      expect(res.success).toBe(true);
      expect(res.license_number).toBe('790198004567');
      expect(res.license_class).toBe('A2');
      expect(res.date_of_birth).toBe('1999-11-20');
      expect(res.issue_date).toBe('2025-01-10');
      expect(res.expiry_date).toBeNull();
    });

    it('returns warning for manual fallback (never throws 500) on blurry/unreadable image or tiny file', async () => {
      const service = new OcrService(makeConfigService());

      const tinyFileRes = await service.extractDocument({
        document_type: 'CCCD',
        file: {
          buffer: Buffer.from('blurry'),
          originalname: 'blur.jpg',
          mimetype: 'image/jpeg',
          size: 6,
        },
      });
      expect(tinyFileRes.success).toBe(false);
      expect(tinyFileRes.confidence).toBe(0);
      expect(tinyFileRes.warning).toBeTruthy();

      const garbageTextRes = await service.extractDocument({
        document_type: 'CCCD',
        raw_text: '### ??? @@@',
      });
      expect(garbageTextRes.success).toBe(false);
      expect(garbageTextRes.warning).toContain('nhập tay');
    });

    it('catches provider errors gracefully and returns structured warning instead of 500', async () => {
      const service = new OcrService(makeConfigService());
      const failingProvider: OcrProvider = {
        name: 'broken-ocr',
        extract: jest.fn().mockRejectedValue(new Error('ETIMEDOUT')),
      };
      service.setProvider(failingProvider);

      const res = await service.extractDocument({
        document_type: 'PASSPORT',
        image_url: 'https://example.com/passport.jpg',
      });

      expect(res.success).toBe(false);
      expect(res.confidence).toBe(0);
      expect(res.provider).toBe('broken-ocr');
      expect(res.warning).toContain('nhập thông tin thủ công');
    });

    it('warns when DRIVER_LICENSE class is unsupported (e.g. car-only B2)', async () => {
      const service = new OcrService(makeConfigService());
      service.setProvider({
        name: 'mock-provider',
        extract: async () => ({
          provider: 'mock-provider',
          full_name: 'LE VAN C',
          license_number: '790111222333',
          license_class: 'B2',
          confidence: 0.92,
        }),
      });

      const res = await service.extractDocument({
        document_type: 'DRIVER_LICENSE',
        image_url: 'https://example.com/gplx.jpg',
      });

      expect(res.license_class).toBeNull();
      expect(res.warning).toContain('B2');
    });

    it('HttpOcrProvider forwards OCR_API_KEY and maps external JSON response', async () => {
      const originalFetch = global.fetch;
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          data: [
            {
              name: 'PHAM MINH D',
              id: '049099001122',
              dob: '05/04/1999',
              nationality: 'Việt Nam',
              doe: '05/04/2039',
              overall_score: 94,
            },
          ],
        }),
      }) as any;

      try {
        const provider = new HttpOcrProvider('https://ocr.example.com/v1/extract', 'secret-key');
        const service = new OcrService(makeConfigService());
        service.setProvider(provider);

        const res = await service.extractDocument({
          document_type: 'CCCD',
          image_url: 'https://example.com/cccd.jpg',
        });

        expect(res.success).toBe(true);
        expect(res.full_name).toBe('PHAM MINH D');
        expect(res.id_number).toBe('049099001122');
        expect(res.date_of_birth).toBe('1999-04-05');
        expect(res.expiry_date).toBe('2039-04-05');
        expect(res.confidence).toBe(0.94);
        expect(global.fetch).toHaveBeenCalledWith(
          'https://ocr.example.com/v1/extract',
          expect.objectContaining({
            method: 'POST',
            headers: expect.objectContaining({ 'x-api-key': 'secret-key' }),
          }),
        );
      } finally {
        global.fetch = originalFetch;
      }
    });

    it('TesseractOcrProvider reads real image buffer locally without OCR_API_URL and parses CCCD fields', async () => {
      const mockRecognize = jest.fn().mockResolvedValue({
        text: [
          'Số / No.: 079201009999',
          'Họ và tên: LE MINH TUAN',
          'Ngày sinh: 22/07/1997',
          'Quốc tịch: Việt Nam',
          'Có giá trị đến: 22/07/2037',
        ].join('\n'),
        confidence: 0.89,
      });

      const provider = new TesseractOcrProvider('vie+eng', mockRecognize);
      const service = new OcrService(makeConfigService());
      service.setProvider(provider);

      const imageBuffer = Buffer.alloc(512, 0xff);
      const res = await service.extractDocument({
        document_type: 'CCCD',
        file: {
          buffer: imageBuffer,
          originalname: 'cccd.jpg',
          mimetype: 'image/jpeg',
          size: imageBuffer.length,
        },
      });

      expect(mockRecognize).toHaveBeenCalledWith(imageBuffer, 'vie+eng');
      expect(res.success).toBe(true);
      expect(res.provider).toBe('tesseract-local');
      expect(res.id_number).toBe('079201009999');
      expect(res.full_name).toBe('LE MINH TUAN');
      expect(res.date_of_birth).toBe('1997-07-22');
      expect(res.expiry_date).toBe('2037-07-22');
      expect(res.warning).toBeNull();
    });

    it('TesseractOcrProvider rejects non-http(s) image URLs safely with warning', async () => {
      const mockRecognize = jest.fn();
      const service = new OcrService(makeConfigService());
      service.setProvider(new TesseractOcrProvider('vie+eng', mockRecognize));

      const res = await service.extractDocument({
        document_type: 'CCCD',
        image_url: 'file:///etc/passwd',
      });

      expect(mockRecognize).not.toHaveBeenCalled();
      expect(res.success).toBe(false);
      expect(res.warning).toContain('http/https');
    });

    it('TesseractOcrProvider downloads image_url via the safe downloader and only passes a Buffer to Tesseract', async () => {
      const imageBuffer = Buffer.alloc(512, 0xaa);
      const mockDownload = jest.fn().mockResolvedValue(imageBuffer);
      const mockRecognize = jest.fn().mockResolvedValue({
        text: ['Số / No.: 079201009999', 'Họ và tên: LE MINH TUAN', 'Ngày sinh: 22/07/1997'].join('\n'),
        confidence: 0.9,
      });
      const service = new OcrService(makeConfigService());
      service.setProvider(new TesseractOcrProvider('vie+eng', mockRecognize, mockDownload));

      const res = await service.extractDocument({
        document_type: 'CCCD',
        image_url: 'https://cdn.example.com/cccd.jpg',
      });

      expect(mockDownload).toHaveBeenCalledWith('https://cdn.example.com/cccd.jpg');
      expect(mockRecognize).toHaveBeenCalledWith(imageBuffer, 'vie+eng');
      expect(typeof mockRecognize.mock.calls[0][0]).not.toBe('string');
      expect(res.id_number).toBe('079201009999');
    });

    it('TesseractOcrProvider returns a manual-entry warning when image_url download is refused', async () => {
      const mockDownload = jest.fn().mockRejectedValue(new Error('URL ảnh trỏ tới địa chỉ nội bộ'));
      const mockRecognize = jest.fn();
      const service = new OcrService(makeConfigService());
      service.setProvider(new TesseractOcrProvider('vie+eng', mockRecognize, mockDownload));

      const res = await service.extractDocument({
        document_type: 'CCCD',
        image_url: 'http://169.254.169.254/latest/meta-data/',
      });

      expect(mockRecognize).not.toHaveBeenCalled();
      expect(res.success).toBe(false);
      expect(res.warning).toContain('Không tải được ảnh từ URL');
    });

    it('TesseractOcrProvider with the default downloader never calls Tesseract for internal URLs', async () => {
      const mockRecognize = jest.fn();
      const service = new OcrService(makeConfigService());
      service.setProvider(new TesseractOcrProvider('vie+eng', mockRecognize));

      for (const url of [
        'http://127.0.0.1/admin',
        'http://localhost:3000/api',
        'http://169.254.169.254/latest/meta-data/',
        'http://[::1]/',
      ]) {
        const res = await service.extractDocument({ document_type: 'CCCD', image_url: url });
        expect(res.success).toBe(false);
      }
      expect(mockRecognize).not.toHaveBeenCalled();
    });

    it('FptAiOcrProvider routes CCCD/DRIVER_LICENSE/PASSPORT endpoints, sends api-key header, strips N/A, and handles errorCode', async () => {
      const originalFetch = global.fetch;
      global.fetch = jest
        .fn()
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            errorCode: 0,
            errorMessage: '',
            data: [
              {
                id: '790198008888',
                name: 'NGUYEN THU HA',
                dob: '10/03/2000',
                nation: 'VIỆT NAM',
                address: 'Đà Lạt, Lâm Đồng',
                class: 'A1',
                date: '15/05/2023',
                doe: 'Không thời hạn',
                overall_score: '95.4',
              },
            ],
          }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            errorCode: 3,
            errorMessage: 'Unable to find ID card in the image',
            data: [],
          }),
        }) as any;

      try {
        const service = new OcrService(makeConfigService({ FPT_AI_API_KEY: 'fpt-live-key' }));

        const gplxRes = await service.extractDocument({
          document_type: 'DRIVER_LICENSE',
          image_url: 'https://example.com/gplx.jpg',
        });

        expect(gplxRes.success).toBe(true);
        expect(gplxRes.provider).toBe('fpt-ai');
        expect(gplxRes.license_number).toBe('790198008888');
        expect(gplxRes.license_class).toBe('A1');
        expect(gplxRes.issue_date).toBe('2023-05-15');
        expect(gplxRes.expiry_date).toBeNull();
        expect(gplxRes.confidence).toBe(0.95);
        expect(global.fetch).toHaveBeenNthCalledWith(
          1,
          'https://api.fpt.ai/vision/dlr/vnm',
          expect.objectContaining({
            method: 'POST',
            headers: { 'api-key': 'fpt-live-key' },
          }),
        );

        const provider = new FptAiOcrProvider('fpt-live-key');
        expect(provider.getEndpointUrl('CCCD')).toBe('https://api.fpt.ai/vision/idr/vnm');
        expect(provider.getEndpointUrl('PASSPORT')).toBe('https://api.fpt.ai/vision/passport/vnm');

        const errRes = await service.extractDocument({
          document_type: 'CCCD',
          image_url: 'https://example.com/blurry.jpg',
        });
        expect(errRes.success).toBe(false);
        expect(errRes.warning).toContain('Unable to find ID card');
      } finally {
        global.fetch = originalFetch;
      }
    });
  });
});

describe('OCR image_url SSRF protection', () => {
  it('isPublicIpAddress blocks loopback, private, link-local, CGNAT, multicast and mapped addresses', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.10',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
      '255.255.255.255',
      '::1',
      '::',
      'fe80::1',
      'fd00::1',
      '::ffff:127.0.0.1',
      '::ffff:7f00:1',
      '[::1]',
      'not-an-ip',
    ]) {
      expect(isPublicIpAddress(ip)).toBe(false);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111', '::ffff:8.8.8.8']) {
      expect(isPublicIpAddress(ip)).toBe(true);
    }
  });

  it('downloadOcrImage rejects internal hosts, odd ports, credentials and non-http schemes before any request', async () => {
    for (const url of [
      'http://127.0.0.1/x.jpg',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/x.jpg',
      'http://[::ffff:127.0.0.1]/x.jpg',
      'http://10.0.0.5/x.jpg',
      'https://example.com:8443/x.jpg',
      'https://user:pass@example.com/x.jpg',
      'file:///etc/passwd',
      'ftp://example.com/x.jpg',
      'not a url',
    ]) {
      await expect(downloadOcrImage(url)).rejects.toThrow();
    }
  });

  it('downloadOcrImage rejects hostnames that resolve to loopback (checked at connect time)', async () => {
    await expect(downloadOcrImage('http://localhost/x.jpg')).rejects.toThrow(/nội bộ|ECONNREFUSED/);
    await expect(downloadOcrImage('http://localhost/x.jpg')).rejects.not.toThrow(/ECONNREFUSED/);
  });
});
