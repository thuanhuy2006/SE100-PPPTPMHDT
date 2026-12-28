import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Reflector } from '@nestjs/core';
import { StorageService } from '../../core/supabase/storage.service';
import { ROLES_KEY } from '../../core/auth/decorators/roles.decorator';
import { CreateModelPhotoUploadUrlDto } from './dto/create-model-photo-upload-url.dto';
import { VehicleModelsController } from './vehicle-models.controller';
import { VehicleModelsService } from './vehicle-models.service';

/** Ảnh dòng xe tải lên kho công khai vehicle-images, khách chưa đăng nhập cũng xem được. */
describe('VehicleModelsService.createPhotoUploadUrl', () => {
  const bucketClient = {
    createSignedUploadUrl: jest.fn(async (path: string, _options?: { upsert: boolean }) => ({
      data: { path, signedUrl: `https://db.test/upload/${path}`, token: 't' },
      error: null,
    })),
    getPublicUrl: jest.fn((path: string) => ({
      data: { publicUrl: `https://db.test/storage/v1/object/public/vehicle-images/${path}` },
    })),
  };
  const from = jest.fn((_bucket: string) => bucketClient);
  const supabase = { getClient: () => ({ storage: { from } }) } as any;
  const service = new VehicleModelsService(supabase, new StorageService(supabase));

  beforeEach(() => jest.clearAllMocks());

  it('cấp link tải lên và link công khai của cùng một file trong vehicle-images', async () => {
    const res = await service.createPhotoUploadUrl({ content_type: 'image/webp' });

    expect(res.path).toMatch(/^models\/model-\d+-[0-9a-f]{8}\.webp$/);
    expect(res.signedUrl).toBe(`https://db.test/upload/${res.path}`);
    expect(res.publicUrl).toBe(
      `https://db.test/storage/v1/object/public/vehicle-images/${res.path}`,
    );
    expect(from.mock.calls.every(([bucket]) => bucket === 'vehicle-images')).toBe(true);
  });

  it('mỗi lần cấp một đường dẫn khác nhau để ảnh mới không bị trình duyệt hiện bản cũ', async () => {
    const [a, b] = await Promise.all([
      service.createPhotoUploadUrl({}),
      service.createPhotoUploadUrl({}),
    ]);
    expect(a.path).toMatch(/\.jpg$/);
    expect(a.path).not.toBe(b.path);
  });

  it('chỉ nhận ảnh JPEG, PNG, WebP', async () => {
    const check = (content_type: string) =>
      validate(plainToInstance(CreateModelPhotoUploadUrlDto, { content_type }));
    expect(await check('image/png')).toHaveLength(0);
    expect(await check('image/svg+xml')).toHaveLength(1);
    expect(await check('text/html')).toHaveLength(1);
  });

  it('chỉ ADMIN được lấy link tải ảnh', () => {
    const roles = new Reflector().get(
      ROLES_KEY,
      VehicleModelsController.prototype.createPhotoUploadUrl,
    );
    expect(roles).toEqual(['ADMIN']);
  });
});
