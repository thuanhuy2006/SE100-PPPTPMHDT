/**
 * [FE-ADMIN-03][FE-ADMIN-08] Nen anh tu may anh / tep thanh chuoi data URL JPEG nho gon
 * de dinh kem vao bien ban (checkout_photos, checkin_photos, photos su co).
 * Anh duoc thu nho canh dai toi da `maxSize` px de giu payload JSON nhe.
 * Anh tach nen thi dung `image/webp`: JPEG khong co nen trong suot, phan trong se thanh mau den.
 */
export async function compressImageToDataUrl(
  file: File,
  maxSize = 960,
  quality = 0.7,
  type: 'image/jpeg' | 'image/webp' = 'image/jpeg',
): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Tệp được chọn không phải là ảnh');
  }
  const sourceUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không đọc được ảnh'));
      el.src = sourceUrl;
    });
    const scale = Math.min(1, maxSize / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL(type, quality);
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }
}

/** Đưa ảnh (data URL) lên kho ảnh qua link tải lên do backend cấp. */
export async function putPhoto(signedUrl: string, photo: string): Promise<void> {
  const file = await (await fetch(photo)).blob();
  const uploaded = await fetch(signedUrl, {
    method: 'PUT',
    headers: { 'Content-Type': file.type || 'image/jpeg' },
    body: file,
  }).catch(() => null);
  if (!uploaded?.ok) {
    throw new Error('Không tải được ảnh lên kho lưu trữ. Kiểm tra kết nối mạng rồi thử lại.');
  }
}
