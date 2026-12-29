import type { Worker } from 'tesseract.js';

/** Cạnh dài của ảnh đưa đi đọc: đủ nét để đọc chữ trên thẻ, nhẹ hơn nhiều so với ảnh gốc của điện thoại. */
const MAX_SIDE = 1600;

/** Vẽ lại ảnh qua canvas: vừa thu nhỏ, vừa xoay đúng chiều theo thông tin máy ảnh. */
async function drawPhoto(file: File): Promise<HTMLCanvasElement> {
  const sourceUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = sourceUrl;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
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

/**
 * Đọc chữ trên ảnh giấy tờ ngay trong trình duyệt, để không phụ thuộc vào tốc độ máy chủ.
 * Đọc hai bản xám của cùng một ảnh vì mỗi bản hay sót một chỗ khác nhau: kênh xanh lá giữ được chữ đỏ
 * (số GPLX), kênh sáng nhất làm mờ hoa văn nền (ngày cấp, hạng). Backend ghép hai lần đọc khi tách trường.
 * `photo` là ảnh đã thu nhỏ để backend tự đọc nếu `text` rỗng.
 */
export async function readDocumentPhoto(file: File): Promise<{ text: string; photo: Blob }> {
  let photo: Blob = file;
  try {
    const canvas = await drawPhoto(file);
    photo = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b ?? file), 'image/jpeg', 0.9));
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
