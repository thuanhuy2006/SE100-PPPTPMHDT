import { ConfigService } from '@nestjs/config';
import {
  HttpOcrProvider,
  normalizeLicenseClass,
  normalizeOcrDate,
  OcrProvider,
  OcrService,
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
  });
});
