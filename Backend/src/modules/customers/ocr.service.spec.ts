import { ConfigService } from '@nestjs/config';
import { OcrDocumentType } from '@shared/types';
import {
  downloadOcrImage,
  FptAiOcrProvider,
  HttpOcrProvider,
  isPublicIpAddress,
  normalizeLicenseClass,
  normalizeOcrDate,
  OcrProvider,
  OcrService,
  parseRawOcrText,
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

    it('reads the "ngày/date .. tháng/month .. năm/year" line and dates split by stray OCR spaces', () => {
      expect(normalizeOcrDate('TP. Hồ Chí Minh, ngày/date 10 tháng/month 01 năm/year 2020')).toBe('2020-01-10');
      expect(normalizeOcrDate('ngày 5 tháng 3 năm 2019')).toBe('2019-03-05');
      expect(normalizeOcrDate('20/1 1/1999')).toBe('1999-11-20');
      expect(normalizeOcrDate('20/11/1 999')).toBe('1999-11-20');
      expect(normalizeOcrDate('Khong thoi han')).toBeNull();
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

    // Nhãn lấy theo mẫu chính thức: GPLX trước 03/2025 (TT 35/2024/TT-BGTVT, mẫu 01), GPLX từ 03/2025
    // (TT 12/2025/TT-BCA), CCCD gắn chip (TT 06/2021/TT-BCA), thẻ Căn cước (TT 16/2024/TT-BCA). Thông tin là bịa.
    describe('bilingual labels on real card layouts', () => {
      const extract = (document_type: OcrDocumentType, lines: string[]) =>
        new OcrService(makeConfigService()).extractDocument({ document_type, raw_text: lines.join('\n') });

      const GPLX = [
        'BỘ GTVT CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
        'MOT Độc lập - Tự do - Hạnh phúc',
        "GIẤY PHÉP LÁI XE / DRIVER'S LICENSE",
        'Số/No: 790123456789',
        'Họ tên/Full name: NGUYỄN VĂN MẪU',
        'Ngày sinh/Date of Birth: 20/11/1999',
        'Quốc tịch/Nationality: VIỆT NAM',
        'Nơi cư trú/Address: P. Linh Trung, Q. Thủ Đức',
        'TP. Hồ Chí Minh',
        'TP. Hồ Chí Minh, ngày/date 10 tháng/month 01 năm/year 2020',
        'Hạng/Class: A1',
        'Có giá trị đến/Expires: 10/01/2030',
      ];
      const GPLX_FIELDS = {
        license_number: '790123456789',
        date_of_birth: '1999-11-20',
        address: 'P. Linh Trung, Q. Thủ Đức, TP. Hồ Chí Minh',
        license_class: 'A1',
        issue_date: '2020-01-10',
      };

      it('GPLX: reads issue date line, bilingual expiry and two-line address', async () => {
        expect(await extract('DRIVER_LICENSE', GPLX)).toMatchObject({
          ...GPLX_FIELDS,
          success: true,
          full_name: 'NGUYỄN VĂN MẪU',
          nationality: 'VIỆT NAM',
          expiry_date: '2030-01-10',
          warning: null,
        });
      });

      it('GPLX: "Không thời hạn" keeps expiry_date null without a warning', async () => {
        const res = await extract('DRIVER_LICENSE', [...GPLX.slice(0, -1), 'Có giá trị đến/Expires: Không thời hạn']);
        expect(res).toMatchObject({ ...GPLX_FIELDS, expiry_date: null, warning: null });
      });

      it('GPLX: tolerates labels Tesseract misreads (wrong accents, "| " prefix, missing colon, trailing noise)', async () => {
        const phoneShot = await extract('DRIVER_LICENSE', [
          'Só/No: 790123456789',
          'Họ tên/Full name: NGUYEN VĂN MAU',
          'Ngay sinh/Date of Birth: 20/11/1999',
          'Quốc tich/Nationality: VIET NAM',
          'Nơi cư trú/Address: P. Linh Trung, Q. Thủ Đức',
          'TP. Hồ Chí Minh /',
          'TP. Hồ Chí Minh, ngày/date 10 tháng/month 01 năm/year 2020',
          'Hạng/Class: A1 KKK',
          'Có giá trị dén/Expires: Không thời hạn “SE',
        ]);
        expect(phoneShot).toMatchObject({
          ...GPLX_FIELDS,
          full_name: 'NGUYEN VĂN MAU',
          nationality: 'VIET NAM',
          expiry_date: null,
          warning: null,
        });

        const smallShot = await extract('DRIVER_LICENSE', [
          'Sồ/No: 790123456789',
          '| Ho lôn/Full name: NGUYEN VĂN MAU',
          '| Ngày sinh/Date of Birth 20/11/1999',
          '| Quốc tich/Nationality: VIỆT NAM',
          '| Nơi cư trú/Address: P. Linh Trung, Q. Thủ Đức',
          '| TP. Hồ Chí Minh',
          '| TP. Hồ Chí Minh, ngay/date 10 tháng/month 01 năm/year 2020',
          'Hạng/Class: A1',
          'Có giá trị dén/Expires 10/01/2030 -',
        ]);
        expect(smallShot).toMatchObject({
          ...GPLX_FIELDS,
          full_name: 'NGUYEN VĂN MAU',
          nationality: 'VIỆT NAM',
          expiry_date: '2030-01-10',
        });
      });

      it('GPLX issued by the police since 03/2025: labelled issue/expiration dates, space after "/"', async () => {
        const res = await extract('DRIVER_LICENSE', [
          "GIẤY PHÉP LÁI XE/ DRIVER'S LICENSE",
          'Số/No: 790123456789',
          'Họ tên/Full name: NGUYỄN VĂN MẪU',
          'Ngày sinh/Date of birth: 20/11/1999',
          'Quốc tịch/Nationality: Việt Nam',
          'Ngày cấp/ Date of issue: 15/03/2025',
          'Ngày hết hạn/ Expiration date: 15/03/2035',
          'Cơ quan cấp/ Issuing authority: Phòng CSGT TP. Hồ Chí Minh',
          'Nơi cư trú/Address: P. Linh Trung, TP. Thủ Đức',
          'Hạng/Class: A',
        ]);
        expect(res).toMatchObject({
          license_number: '790123456789',
          full_name: 'NGUYỄN VĂN MẪU',
          date_of_birth: '1999-11-20',
          nationality: 'Việt Nam',
          issue_date: '2025-03-15',
          expiry_date: '2035-03-15',
          address: 'P. Linh Trung, TP. Thủ Đức',
          license_class: 'A',
          warning: null,
        });
      });

      it('keeps the best of two readings of one photo: the name with most accents, and fields only one reading has', async () => {
        const res = await extract('DRIVER_LICENSE', [
          'Số/No: 790123456789',
          'Họ tên/Full name: DÁNG QUỐC BẢO',
          'Có giá trị đến/Expires: Không thời hạn',
          'Họ tên/Full name: ĐẶNG QUỐC BẢO',
          'TP. Hồ Chí Minh, ngày/date 16 tháng/month 12 năm/year 2024',
          'Hạng/Class: A1',
        ]);
        expect(res).toMatchObject({
          license_number: '790123456789',
          full_name: 'ĐẶNG QUỐC BẢO',
          issue_date: '2024-12-16',
          license_class: 'A1',
        });
      });

      it('GPLX: warns to type the issue date when it cannot be read', async () => {
        const res = await extract('DRIVER_LICENSE', GPLX.filter((line) => !line.includes('ngày/date')));
        expect(res.success).toBe(true);
        expect(res.issue_date).toBeNull();
        expect(res.warning).toContain('ngày cấp');
      });

      const CCCD = [
        'CĂN CƯỚC CÔNG DÂN',
        'Citizen Identity Card',
        'Số / No.: 079099001234',
        'Họ và tên / Full name:',
        'NGUYỄN VĂN MẪU',
        'Ngày sinh / Date of birth: 20/11/1999',
        'Giới tính / Sex: Nam   Quốc tịch / Nationality: Việt Nam',
        'Quê quán / Place of origin:',
        'Bến Tre',
        'Nơi thường trú / Place of residence: 12 Đường Số 1',
      ];
      const CCCD_FIELDS = {
        success: true,
        id_number: '079099001234',
        full_name: 'NGUYỄN VĂN MẪU',
        date_of_birth: '1999-11-20',
        nationality: 'Việt Nam',
        address: '12 Đường Số 1, Linh Trung, Thủ Đức, TP. Hồ Chí Minh',
        expiry_date: '2039-11-20',
        issue_date: null,
        warning: null,
      };

      it('CCCD: reads values after or below bilingual labels, with a two-line address', async () => {
        const res = await extract('CCCD', [
          ...CCCD,
          'Linh Trung, Thủ Đức, TP. Hồ Chí Minh',
          'Có giá trị đến: 20/11/2039',
          'Date of expiry',
        ]);
        expect(res).toMatchObject(CCCD_FIELDS);
      });

      it('CCCD: keeps the second address line when OCR merges it with the expiry date printed beside it', async () => {
        const res = await extract('CCCD', [
          ...CCCD,
          'Có giá trị đến: 20/11/2039 Linh Trung, Thủ Đức, TP. Hồ Chí Minh',
          'Date of expiry',
        ]);
        expect(res).toMatchObject(CCCD_FIELDS);
      });

      it('CCCD: nationality is always Việt Nam, whatever OCR reads next to the label', async () => {
        for (const noisy of ['Việt Nam -', 'Viet Narn ~ c', 'VIÊT NAM /', 'z SN Ầ']) {
          const res = await extract('CCCD', [
            'Số / No.: 079099001234',
            `Giới tính / Sex: Nam Quốc tịch / Nationality: ${noisy}`,
          ]);
          expect(res.nationality).toBe('Việt Nam');
        }
      });

      // Ba kiểu đọc sai dưới đây lấy theo chữ Tesseract đọc được từ thẻ thật; tên, số và ngày là bịa.
      it('Căn cước 2024 front, real photo: half-lost labels still give the name and the birth date', async () => {
        for (const [nameLabel, dobLabel] of [
          ['Ho. chữ đệm và tên ii tind ‘', 'Ngày. tháng. nằm sinh Date of birt Giới tinh / Sex !'],
          ['Ho chu đệm va tên khai tín!', 'Ngày. thang nằm sinh Cate of batt Giới tinh / Sox'],
          ['cna ”fo.numbor', 'Ngày, tháng. adm sinh Date of bits Giới tinh / Sex'],
        ]) {
          const res = await extract('CCCD', [
            'CONG HÒA XÃ HOI CHỦ NGHIA VIET NAM',
            'Độc lập - Tự do - Hạnh phúc',
            'CĂN CƯỚC',
            '$6 đính đanh cá nhin tion number',
            '079203001234',
            nameLabel,
            'TRẦN QUỐC BẢO',
            dobLabel,
            '18/05/2003 Nam 4 4',
            'Quốc tich  Nasonasty A /',
            '3 Viét Nam ¢',
          ]);
          expect(res).toMatchObject({
            id_number: '079203001234',
            full_name: 'TRẦN QUỐC BẢO',
            date_of_birth: '2003-05-18',
            nationality: 'Việt Nam',
          });
        }
      });

      const CARD_BACK = [
        'Nơi cũ trú',
        'ïece of residence. Thôn Tân Lập',
        'Tân Hải, Hàm Tân, Bình Thuận',
        'Nơi đăng ký khai sinh / Place of birth:',
        'Tân Hải, Hàm Tân, Bình Thuận',
        '= Ngày, tháng, nam cấp / Date of issue',
        'BE ETE 12/03/2025',
        'H— E Ngày, thang, nam hết han /Date of expiry SH ”',
        'IE 18/05/2043 <<',
        '— BỘ CÔNG AN/#wisrayOEEUBLIGSEOURITY 2 << S<',
        'IDVNM2030012345079203001234<<0',
        '0305185M4305183VNM<<<<<<<<<<<8',
        "' TRAN<<QUOC<BAO<<<<<<<<<<<<<<",
      ];

      it('Căn cước 2024 back, real photo: machine-readable lines give number, birth date and name', async () => {
        expect(await extract('CCCD', CARD_BACK)).toMatchObject({
          success: true,
          id_number: '079203001234',
          full_name: 'TRAN QUOC BAO',
          date_of_birth: '2003-05-18',
          nationality: 'Việt Nam',
          address: 'Thôn Tân Lập, Tân Hải, Hàm Tân, Bình Thuận',
          issue_date: '2025-03-12',
          expiry_date: '2043-05-18',
        });
      });

      it('CCCD back: drops a machine-readable value whose check digit does not match', async () => {
        const misread = CARD_BACK.slice(-3).map((line) => line.replace('2030012345079', '2030012395079').replace('0305185', '0805185'));
        expect(await extract('CCCD', misread)).toMatchObject({
          id_number: null,
          date_of_birth: null,
          full_name: 'TRAN QUOC BAO',
        });
      });

      it('GPLX, real photo: "1" read as "|" in the issue date and "A1" read as "Al"', async () => {
        const lines = (signed: string, cls: string) => [
          '790123456789 s',
          'E1o tên/ Full name TRẦN QUỐC BẢO',
          '!Ngày sinh/ Date of Birth 18/05/2003',
          'Quốc tịch/ Nationality VIỆT NAM',
          'Noi cư trú/Address Thôn Tân Lập',
          'X. Tân Hải, H. Hàm Tân, T. Bình Thuận',
          signed,
          'TUQ. GIÁM BOC SO GTVT TP.HCM',
          cls,
          'Có giá tri đến/Expires. Không thời hạn Ngô Văn Mẫu',
        ];
        for (const [signed, cls] of [
          ['TP. Hé Chí Minh, ngay/date | 6 tháng/month 12 năm/year 2024', 'giạng/Clau Al Apa pet'],
          ['TP. Hé Chí Minh ngày/dote Ï 6 thang/month 12năm/year 2024', '¡- Giạng/Clae Al'],
          ['TP. Hé Chí Minh, ngày/date 16 tháng/month | 2 năm/year 2024', ';lang Claur AI VN hs'],
          ['TP. Hồ Chi Minh, ngay/date | 6 théng/month 12 ndm/year 2024', 'Điạng/Clav. Al'],
          ['‘hi Minh, ngay/date 1 6tháng/morith 1 2 nam/ear 2024', '¡ glạng/Cla Al'],
        ]) {
          expect(await extract('DRIVER_LICENSE', lines(signed, cls))).toMatchObject({
            license_number: '790123456789',
            full_name: 'TRẦN QUỐC BẢO',
            date_of_birth: '2003-05-18',
            license_class: 'A1',
            issue_date: '2024-12-16',
            expiry_date: null,
            warning: null,
          });
        }
        // GPLX in ngày đủ hai chữ số: còn một chữ số là đọc sót, thà để trống
        const lostDigit = await extract(
          'DRIVER_LICENSE',
          lines('TP. Hồ Chí Minh, ngày/date 6 tháng/month 12 năm/year 2024', 'Hạng/Class: A1'),
        );
        expect(lostDigit.issue_date).toBeNull();
        expect(lostDigit.warning).toContain('ngày cấp');
      });

      describe('QR code printed on the CCCD', () => {
        it('takes every field from the code, even when OCR text around it says otherwise', async () => {
          const res = await extract('CCCD', [
            '079203001234|023456789|Trần Quốc Bảo|18052003|Nam|12 Đường Số 1, Linh Trung, Thủ Đức, TP. Hồ Chí Minh|12032021',
            'Số / No.: 079203001299',
            'Họ và tên / Full name: TRAN QUOC BAO',
          ]);
          expect(res).toMatchObject({
            success: true,
            provider: 'cccd-qr',
            id_number: '079203001234',
            full_name: 'TRẦN QUỐC BẢO',
            date_of_birth: '2003-05-18',
            nationality: 'Việt Nam',
            address: '12 Đường Số 1, Linh Trung, Thủ Đức, TP. Hồ Chí Minh',
            issue_date: '2021-03-12',
            confidence: 1,
            warning: null,
          });
        });

        it('accepts a code without the old ID number and with extra fields at the end', async () => {
          const res = await extract('CCCD', ['079203001234||Trần Quốc Bảo|18052003|Nam|Quận 12, TP. Hồ Chí Minh|12032025||Tên Cha|Tên Mẹ|']);
          expect(res).toMatchObject({ provider: 'cccd-qr', full_name: 'TRẦN QUỐC BẢO', issue_date: '2025-03-12' });
        });

        it('ignores a code that is not a CCCD code or has an impossible birth date, and reads the text instead', async () => {
          for (const code of ['https://example.com/a|b', '079203001234||Trần Quốc Bảo|99992003|Nam|Quận 12|12032021']) {
            const res = await extract('CCCD', [code, ...CCCD]);
            expect(res.provider).toBe('tesseract-local');
            expect(res.full_name).toBe('NGUYỄN VĂN MẪU');
          }
        });
      });

      it('CCCD: returns null instead of a label when the value is missing', async () => {
        const res = await extract('CCCD', [
          'Số / No.: 079099001234',
          'Họ và tên / Full name:',
          'Ngày sinh / Date of birth: 20/11/1999',
          'Nơi thường trú / Place of residence:',
          'Có giá trị đến: 20/11/2039',
          'Date of expiry',
        ]);
        expect(res).toMatchObject({ full_name: null, address: null, date_of_birth: '1999-11-20' });
      });

      it('drops a half-misread label instead of returning it as the value', async () => {
        const res = await extract('CCCD', [
          'Số / No.: 079099001234',
          'Họ và tên / Fu11 narne:',
          'NGUYỄN VĂN MẪU',
          'Quốc tịch / Natlonallty: Việt Nam',
          'Nơi thường trú / P1ace of res1dence: 12 Đường Số 1',
          'C0 g1á tr1 đ3n / Date of expiry: 20/11/2039',
        ]);
        expect(res).toMatchObject({
          full_name: 'NGUYỄN VĂN MẪU',
          nationality: 'Việt Nam',
          address: '12 Đường Số 1',
          expiry_date: '2039-11-20',
        });
      });

      it('CCCD: does not mistake a "Hàng ..." street for the licence class label', async () => {
        const res = await extract('CCCD', [
          'Số / No.: 001099001234',
          'Nơi thường trú / Place of residence: 5 Hàng Bài',
          'Hoàn Kiếm, Hà Nội',
        ]);
        expect(res.address).toBe('5 Hàng Bài, Hoàn Kiếm, Hà Nội');
      });

      it('CCCD back: reads the issue date', () => {
        const parsed = parseRawOcrText('CCCD', 'Ngày, tháng, năm / Date, month, year: 25/04/2021');
        expect(normalizeOcrDate(parsed.issue_date)).toBe('2021-04-25');
      });

      it('Căn cước 2024 front: values sit under the labels, sex and nationality share one row', async () => {
        const res = await extract('CCCD', [
          'CĂN CƯỚC',
          'IDENTITY CARD',
          'Số định danh cá nhân / Personal identification number',
          '079099001234',
          'Họ, chữ đệm và tên khai sinh / Full name',
          'NGUYỄN VĂN MẪU',
          'Ngày, tháng, năm sinh / Date of birth',
          '20/11/1999',
          'Giới tính / Sex Quốc tịch / Nationality',
          'Nam Việt Nam',
        ]);
        expect(res).toMatchObject({
          id_number: '079099001234',
          full_name: 'NGUYỄN VĂN MẪU',
          date_of_birth: '1999-11-20',
          nationality: 'Việt Nam',
        });
      });

      it('Căn cước 2024 back: reads residence, issue and expiry dates', () => {
        const parsed = parseRawOcrText(
          'CCCD',
          [
            'Nơi cư trú / Place of residence',
            '12 Đường Số 1, Linh Trung',
            'Thủ Đức, TP. Hồ Chí Minh',
            'Nơi đăng ký khai sinh / Place of birth',
            'Mỏ Cày Nam, Bến Tre',
            'Ngày, tháng, năm cấp / Date of issue',
            '01/08/2024',
            'Ngày, tháng, năm hết hạn / Date of expiry',
            '20/11/2039',
          ].join('\n'),
        );
        expect(parsed.address).toBe('12 Đường Số 1, Linh Trung, Thủ Đức, TP. Hồ Chí Minh');
        expect(normalizeOcrDate(parsed.issue_date)).toBe('2024-08-01');
        expect(normalizeOcrDate(parsed.expiry_date)).toBe('2039-11-20');
      });

      const PASSPORT_TAIL = [
        'Quốc tịch / Nationality',
        'VIỆT NAM / VIETNAMESE',
        'Ngày sinh / Date of birth Giới tính / Sex',
        '20/11/1999 NAM / M',
        'Nơi sinh / Place of birth Số ĐDCN, CMND / ID No.',
        'BẾN TRE 079099001234',
      ];
      const PASSPORT_HEAD = [
        'HỘ CHIẾU Loại / Type Mã số / Code Số hộ chiếu / Passport N°',
        'PASSPORT P VNM P01234567',
      ];
      const PASSPORT_FIELDS = {
        success: true,
        full_name: 'NGUYỄN VĂN MẪU',
        id_number: 'P01234567',
        nationality: 'VIỆT NAM',
        date_of_birth: '1999-11-20',
      };

      it('passport: matches two-column date labels with the dates below them', async () => {
        const dates = ['Ngày cấp / Date of issue Ngày hết hạn / Date of expiry', '29/12/2022 29/12/2032'];
        const expected = { ...PASSPORT_FIELDS, issue_date: '2022-12-29', expiry_date: '2032-12-29' };

        expect(
          await extract('PASSPORT', [
            ...PASSPORT_HEAD,
            'Họ và tên / Full name',
            'NGUYỄN VĂN MẪU',
            ...PASSPORT_TAIL,
            ...dates,
          ]),
        ).toMatchObject(expected);
        expect(
          await extract('PASSPORT', [
            ...PASSPORT_HEAD,
            'Họ / Surname',
            'NGUYỄN',
            'Chữ đệm và tên / Given names',
            'VĂN MẪU',
            ...PASSPORT_TAIL,
            ...dates,
          ]),
        ).toMatchObject(expected);
      });

      it('foreign passport: never returns the label of the next column as the nationality', async () => {
        const res = await extract('PASSPORT', [
          'Passeport n° / Passport No.',
          '12AB34567',
          'Nom / Surname',
          'MARTIN',
          'Prénoms / Given names',
          'JEAN PAUL',
          'Nationalité / Nationality Date de naissance / Date of birth',
          'Française 13/07/1990',
        ]);
        expect(res).toMatchObject({
          id_number: '12AB34567',
          full_name: 'MARTIN JEAN PAUL',
          nationality: null,
          date_of_birth: '1990-07-13',
        });
      });

      it('passport: leaves both dates empty when only one of two column dates is readable', async () => {
        const res = await extract('PASSPORT', [
          ...PASSPORT_HEAD,
          'Họ và tên / Full name',
          'NGUYỄN VĂN MẪU',
          ...PASSPORT_TAIL,
          'Ngày cấp / Date of issue Ngày hết hạn / Date of expiry',
          '29/12/2O22 29/12/2032',
        ]);
        expect(res).toMatchObject({ issue_date: null, expiry_date: null });
      });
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

    it('loads the Tesseract worker once for many scans, and loads again after a failed load', async () => {
      const recognize = jest.fn().mockResolvedValue({ data: { text: 'Số / No.: 079201009999', confidence: 90 } });
      const createWorker = jest
        .fn()
        .mockRejectedValueOnce(new Error('offline'))
        .mockResolvedValue({ recognize, setParameters: jest.fn() });
      jest.doMock('tesseract.js', () => ({ createWorker }));

      const service = new OcrService(makeConfigService());
      service.setProvider(new TesseractOcrProvider('test-lang'));
      const buffer = Buffer.alloc(512, 0xff);
      const scan = () =>
        service.extractDocument({
          document_type: 'CCCD',
          file: { buffer, originalname: 'a.jpg', mimetype: 'image/jpeg', size: buffer.length },
        });

      expect((await scan()).id_number).toBeNull();
      expect((await scan()).id_number).toBe('079201009999');
      await Promise.all([scan(), scan()]);
      expect(createWorker).toHaveBeenCalledTimes(2);
      expect(recognize).toHaveBeenCalledTimes(3);
      jest.dontMock('tesseract.js');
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
