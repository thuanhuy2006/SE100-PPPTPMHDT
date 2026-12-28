import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { IncidentsService } from './incidents.service';

/** BE1-13: ảnh sự cố tải lên kho incident-photos qua StorageService (BE3-11). */
function chain(result: any, calls: any[] = []) {
  const c: any = {};
  ['select', 'insert', 'update', 'delete', 'eq', 'neq', 'in', 'order'].forEach((m) => {
    c[m] = jest.fn((...args: any[]) => {
      calls.push([m, ...args]);
      return c;
    });
  });
  c.single = jest.fn(() => Promise.resolve(result));
  c.then = (ok: any, fail: any) => Promise.resolve(result).then(ok, fail);
  return c;
}

describe('IncidentsService incident photos (BE1-13)', () => {
  const agreementId = '11111111-1111-4111-8111-111111111111';
  let storage: { createSignedUploadUrl: jest.Mock; createSignedViewUrl: jest.Mock };
  let client: any;

  function serviceWith(fromImpl: (table: string) => any) {
    client = { from: jest.fn(fromImpl) };
    return new IncidentsService(
      { getClient: () => client } as any,
      { prepareSwapVehicle: jest.fn() } as any,
      { create: jest.fn() } as any,
      { get: async () => ({ debt_due_days: 7 }) } as any,
      storage as any,
    );
  }

  beforeEach(() => {
    storage = {
      createSignedUploadUrl: jest.fn(async (bucket: string, path: string) => ({
        bucket,
        path,
        signedUrl: `https://storage.example/upload/${path}`,
        token: 'tok',
      })),
      createSignedViewUrl: jest.fn(async (_bucket: string, path: string) => {
        if (/^https?:\/\//.test(path)) return path;
        if (path.includes('broken')) throw new BadRequestException('missing file');
        return `https://storage.example/view/${path}`;
      }),
    };
  });

  it('issues an upload URL in incident-photos under the agreement folder', async () => {
    const service = serviceWith(() =>
      chain({
        data: { agreement_id: agreementId, status: 'CHECKED_OUT', pickup_branch_id: 'b1', return_branch_id: 'b2' },
        error: null,
      }),
    );

    const res = await service.createPhotoUploadUrl(agreementId, { content_type: 'image/png' }, {
      role: 'STAFF',
      branch_id: 'b2',
      profile: { branch_id: 'b2' },
    } as any);

    expect(storage.createSignedUploadUrl).toHaveBeenCalledTimes(1);
    const [bucket, path] = storage.createSignedUploadUrl.mock.calls[0];
    expect(bucket).toBe('incident-photos');
    expect(path).toMatch(new RegExp(`^${agreementId}/incident-\\d+-[0-9a-f]+\\.png$`));
    expect(res.path).toBe(path);
  });

  it('trạm nào nhận xe cũng xin được link ảnh sự cố khi xe còn ở ngoài', async () => {
    const service = serviceWith(() =>
      chain({
        data: { agreement_id: agreementId, status: 'CHECKED_OUT', pickup_branch_id: 'b1', return_branch_id: 'b1' },
        error: null,
      }),
    );
    await expect(
      service.createPhotoUploadUrl(agreementId, {}, { role: 'STAFF', branch_id: 'b9' }),
    ).resolves.toBeDefined();
  });

  it('refuses upload URLs for another branch or an agreement that is not out', async () => {
    const service = serviceWith(() =>
      chain({
        data: { agreement_id: agreementId, status: 'COMPLETED', pickup_branch_id: 'b1', return_branch_id: 'b1' },
        error: null,
      }),
    );

    await expect(
      service.createPhotoUploadUrl(agreementId, {}, { role: 'STAFF', branch_id: 'b9', profile: { branch_id: 'b9' } } as any),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.createPhotoUploadUrl(agreementId, {})).rejects.toBeInstanceOf(BadRequestException);
    expect(storage.createSignedUploadUrl).not.toHaveBeenCalled();
  });

  it('create rejects base64 photos and paths of another agreement, and stores own paths', async () => {
    const inserted: any[] = [];
    let agreementReads = 0;
    const service = serviceWith((table: string) => {
      if (table === 'rental_agreements') {
        agreementReads++;
        if (agreementReads === 1) {
          return chain({
            data: { agreement_id: agreementId, status: 'CHECKED_OUT', items: [{ item_id: 'it-1', vehicle_id: 'v-1', status: 'CHECKED_OUT' }] },
            error: null,
          });
        }
        return chain({ data: [{ agreement_id: agreementId }], error: null });
      }
      return chain({ data: { incident_id: 'inc-1' }, error: null }, inserted);
    });
    const base = { agreement_id: agreementId, description: 'Xe tắt máy', fault_party: 'VEHICLE_TECHNICAL' as any };

    await expect(
      service.create({ ...base, photos: ['data:image/jpeg;base64,AAAA'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.create({ ...base, photos: ['22222222-2222-4222-8222-222222222222/incident-1.jpg'] }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(inserted.some((c) => c[0] === 'insert')).toBe(false);

    agreementReads = 0;
    await service.create({ ...base, photos: [`incident-photos/${agreementId}/incident-1.jpg`] });
    const insertCall = inserted.find((c) => c[0] === 'insert');
    expect(insertCall[1].photos).toEqual([`${agreementId}/incident-1.jpg`]);
  });

  it('findOne returns signed view URLs, keeping old URLs and leaving unsignable files null', async () => {
    const service = serviceWith(() =>
      chain({
        data: {
          incident_id: 'inc-1',
          agreement_id: agreementId,
          photos: [`${agreementId}/incident-1.jpg`, 'https://old.example/p.jpg', `${agreementId}/broken.jpg`],
          agreement: { pickup_branch_id: 'b1', return_branch_id: 'b1' },
          vehicle: { current_branch_id: 'b1' },
        },
        error: null,
      }),
    );

    const res = await service.findOne('inc-1');
    expect(res.photo_urls).toEqual([
      `https://storage.example/view/${agreementId}/incident-1.jpg`,
      'https://old.example/p.jpg',
      null,
    ]);
    expect(storage.createSignedViewUrl.mock.calls[0][0]).toBe('incident-photos');
  });
});
