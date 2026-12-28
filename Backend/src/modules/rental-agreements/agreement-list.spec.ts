import { RentalAgreementsService } from './rental-agreements.service';

describe('GET /rental-agreements [FIX-08]', () => {
  it('lấy kèm dòng xe và biển số của từng hạng mục, giống trang chi tiết', async () => {
    const selects: string[] = [];
    const query: any = {
      select: (columns: string) => (selects.push(columns), query),
      eq: () => query,
      order: async () => ({ data: [], error: null }),
      single: async () => ({ data: { agreement_id: 'ag-1', customer_id: 'c-1' }, error: null }),
    };
    const service: RentalAgreementsService = Object.assign(Object.create(RentalAgreementsService.prototype), {
      supabaseService: { getClient: () => ({ from: () => query }) },
    });

    await service.findAll({}, { role: 'CUSTOMER', profile: { id: 'c-1', customer_id: 'c-1' } });

    const items = selects[0].match(/items:rental_agreement_items\((.*?\)(?:, \w+:\w+\(\*\))*)\)/)?.[1];
    expect(items).toContain('model:vehicle_models(*)');
    expect(items).toContain('vehicle:vehicles(*)');
  });
});
