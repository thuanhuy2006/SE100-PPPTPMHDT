import type { Worker } from 'tesseract.js';
import type { OcrDocumentType } from '@shared/types';

/**
 * Thêm vào `accept` của ô chọn ảnh. Chrome trên Android thấy chỉ nhận ảnh thì mở thẳng bộ sưu tập, không cho chụp;
 * có thêm một kiểu lạ thì mở bảng chọn đầy đủ của máy (Máy ảnh, Thư viện, Tệp). Trình duyệt khác bỏ qua kiểu này.
 */
export const OPEN_CAMERA_CHOICE = 'android/force-camera-workaround';

/** Cạnh dài của ảnh đưa đi đọc: đủ nét để đọc chữ trên thẻ, nhẹ hơn nhiều so với ảnh gốc của điện thoại. */
const MAX_SIDE = 1600;

/** Vẽ lại ảnh qua canvas: vừa thu nhỏ, vừa xoay đúng chiều theo thông tin máy ảnh. */
async function drawPhoto(file: File, maxSide = MAX_SIDE): Promise<HTMLCanvasElement> {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = sourceUrl;
    await img.decode();
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

/** Ảnh chụp từ camera hay vượt giới hạn dung lượng: thu nhỏ thay vì bắt khách chụp lại. Vẫn đủ nét để đọc mã QR. */
export async function fitPhotoSize(file: File, maxBytes: number): Promise<File> {
  if (file.size <= maxBytes) return file;
  try {
    const canvas = await drawPhoto(file, 2600);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    return blob ? new File([blob], 'giay-to.jpg', { type: 'image/jpeg' }) : file;
  } catch {
    return file;
  }
}

/** Đổi ảnh màu thành ảnh xám, lấy độ sáng mỗi điểm theo `pick`. */
function toGray(photo: HTMLCanvasElement, pick: (r: number, g: number, b: number) => number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = photo.width;
  canvas.height = photo.height;
  const pixels = photo.getContext('2d')!.getImageData(0, 0, photo.width, photo.height);
  const d = pixels.data;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = pick(d[i], d[i + 1], d[i + 2]);
  canvas.getContext('2d')!.putImageData(pixels, 0, 0);
  return canvas;
}

let readers: Promise<Worker[]> | null = null;

/**
 * Nạp hai bộ nhận dạng (hai lần đọc chạy song song) một lần rồi dùng chung.
 * Lần đầu cần mạng để tải, sau đó trình duyệt giữ lại.
 */
function getReaders(): Promise<Worker[]> {
  readers ??= import('tesseract.js').then(({ createWorker, PSM }) => {
    const load = async () => {
      const reader = await createWorker(['vie', 'eng']);
      // Thẻ có nhiều cột, nên để bộ nhận dạng tự chia bố cục thay vì coi cả ảnh là một khối chữ
      await reader.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
      return reader;
    };
    return Promise.all([load(), load()]);
  });
  readers.catch(() => {
    readers = null;
  });
  return readers;
}

/** Quá thời gian này mà chưa đọc xong mã QR (mạng chậm) thì chuyển sang nhận dạng chữ. */
const QR_TIMEOUT_MS = 5_000;

/** Đọc mã QR in trên CCCD. Dùng ảnh gốc vì mã rất dày, thu nhỏ là mất nét. Không thấy mã thì trả null. */
async function readCardQr(file: File): Promise<string | null> {
  try {
    const read = async () => {
      const { prepareZXingModule, readBarcodes } = await import('zxing-wasm/reader');
      // File giải mã đi kèm web, không tải từ máy chủ ngoài như mặc định của thư viện
      const wasmUrl = new URL('zxing-wasm/reader/zxing_reader.wasm', import.meta.url).href;
      prepareZXingModule({ overrides: { locateFile: () => wasmUrl } });
      return readBarcodes(file, { formats: ['QRCode'], maxNumberOfSymbols: 1 });
    };
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('QR timeout')), QR_TIMEOUT_MS));
    const [code] = await Promise.race([read(), timeout]);
    // Mã CCCD bắt đầu bằng số định danh 12 số; mã khác (ví dụ đường dẫn) thì vẫn nhận dạng chữ như thường
    return code && /^\d{12}\|/.test(code.text) ? code.text : null;
  } catch {
    return null;
  }
}

/**
 * Đọc chữ trên ảnh giấy tờ ngay trong trình duyệt, để không phụ thuộc vào tốc độ máy chủ.
 * Đọc hai bản xám của cùng một ảnh vì mỗi bản hay sót một chỗ khác nhau: kênh xanh lá giữ được chữ đỏ
 * (số GPLX), kênh sáng nhất làm mờ hoa văn nền (ngày cấp, hạng). Backend ghép hai lần đọc khi tách trường.
 * CCCD có mã QR đọc được thì chỉ gửi nội dung mã: vừa đúng từng chữ, vừa không phải nhận dạng chữ.
 * `photo` là ảnh đã thu nhỏ để backend tự đọc nếu `text` rỗng.
 */
export async function readDocumentPhoto(
  file: File,
  documentType: OcrDocumentType,
): Promise<{ text: string; photo: Blob }> {
  let photo: Blob = file;
  try {
    const canvas = await drawPhoto(file);
    photo = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.9));
    // Nạp sẵn bộ nhận dạng chữ trong lúc đọc QR, để các ảnh sau không phải chờ
    getReaders().catch(() => undefined);
    const code = documentType === 'CCCD' ? await readCardQr(file) : null;
    if (code) return { text: code, photo };
    const [first, second] = await getReaders();
    const [green, brightest] = await Promise.all([
      first.recognize(toGray(canvas, (_r, g) => g)),
      second.recognize(toGray(canvas, (r, g, b) => Math.max(r, g, b))),
    ]);
    return { text: `${green.data.text}\n${brightest.data.text}`.trim(), photo };
  } catch {
    return { text: '', photo };
  }
}

/** Hai tên giống nhau nhưng khác dấu thì trả về tên nhiều dấu hơn, vì OCR hay làm rơi dấu; khác tên thì trả null. */
export function moreAccentedName(a: string, b: string): string | null {
  const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').trim().toLowerCase();
  const marks = (s: string) => (s.normalize('NFD').match(/[\u0300-\u036fđ]/gi) ?? []).length;
  if (plain(a) !== plain(b)) return null;
  return marks(b) > marks(a) ? b : a;
}
