import * as assert from 'node:assert/strict';
import {
  calculateModelSlotAvailability,
  validateCustomerLegalAndLicenseEligibility,
  selectBestPromotion,
  computeModificationDeposit,
} from './rental-domain.engine';

describe('rental-domain.engine', () => {
  it('computes expected vehicle branch from prior one-way rental and enforces buffer days', () => {
    const vehicles = [
      {
        vehicle_id: 'v1',
        model_id: 'm1',
        current_branch_id: 'bA',
        status: 'AVAILABLE',
        odometer: 1000,
        last_maintenance_odo: 0,
        maintenance_interval_km: 5000,
        insurance_expiry_date: '2027-12-31',
      },
      {
        vehicle_id: 'v2',
        model_id: 'm1',
        current_branch_id: 'bB',
        status: 'RENTED',
        odometer: 1200,
        last_maintenance_odo: 0,
        maintenance_interval_km: 5000,
        insurance_expiry_date: '2027-12-31',
      },
    ];
    // v2 is currently at bB but has a schedule returning to bA on Nov 3 (with 1 buffer day -> ready Nov 5)
    const intervals = [
      {
        vehicle_id: 'v2',
        start_at: '2026-11-01T08:00:00Z',
        end_at: '2026-11-03T18:00:00Z',
        from_branch_id: 'bB',
        to_branch_id: 'bA',
        source: 'AGREEMENT' as const,
      },
    ];
    const resReady = calculateModelSlotAvailability({
      branchId: 'bA',
      modelId: 'm1',
      pickupAt: '2026-11-05T08:00:00Z',
      returnAt: '2026-11-07T18:00:00Z',
      requestedQuantity: 2,
      bufferDays: 1,
      vehicles,
      intervals,
      unassignedDemands: [],
    });
    assert.equal(resReady.physicalSupply, 2);
    assert.equal(resReady.remainingSlots, 2);
    assert.equal(resReady.available, true);

    // Querying Nov 4 (violates 1-day buffer after Nov 3 18:00Z for v2) -> only v1 is ready
    const resBufferBlocked = calculateModelSlotAvailability({
      branchId: 'bA',
      modelId: 'm1',
      pickupAt: '2026-11-04T08:00:00Z',
      returnAt: '2026-11-06T18:00:00Z',
      requestedQuantity: 2,
      bufferDays: 1,
      vehicles,
      intervals,
      unassignedDemands: [],
    });
    assert.equal(resBufferBlocked.remainingSlots, 1);
    assert.equal(resBufferBlocked.available, false);
  });

  it('deducts prior one-way unassigned booking from source branch but not round-trip unassigned booking after buffer', () => {
    const vehicles = [
      {
        vehicle_id: 'v1',
        model_id: 'm1',
        current_branch_id: 'bA',
        status: 'AVAILABLE',
        odometer: 500,
        last_maintenance_odo: 0,
        maintenance_interval_km: 5000,
        insurance_expiry_date: '2027-12-31',
      },
      {
        vehicle_id: 'v2',
        model_id: 'm1',
        current_branch_id: 'bA',
        status: 'AVAILABLE',
        odometer: 500,
        last_maintenance_odo: 0,
        maintenance_interval_km: 5000,
        insurance_expiry_date: '2027-12-31',
      },
    ];
    const unassignedDemands = [
      // One-way unassigned booking leaving bA -> bB on Nov 1..Nov 2 (drains 1 vehicle from bA!)
      {
        agreement_id: 'ag-oneway',
        model_id: 'm1',
        pickup_branch_id: 'bA',
        return_branch_id: 'bB',
        expected_pickup_at: '2026-11-01T08:00:00Z',
        expected_return_at: '2026-11-02T18:00:00Z',
        buffer_days: 1,
      },
      // Round-trip unassigned booking bA -> bA on Nov 1..Nov 2 (returns to bA, ready after 1 buffer day)
      {
        agreement_id: 'ag-round',
        model_id: 'm1',
        pickup_branch_id: 'bA',
        return_branch_id: 'bA',
        expected_pickup_at: '2026-11-01T08:00:00Z',
        expected_return_at: '2026-11-02T18:00:00Z',
        buffer_days: 1,
      },
    ];
    const res = calculateModelSlotAvailability({
      branchId: 'bA',
      modelId: 'm1',
      pickupAt: '2026-11-05T08:00:00Z',
      returnAt: '2026-11-06T18:00:00Z',
      requestedQuantity: 2,
      bufferDays: 1,
      vehicles,
      intervals: [],
      unassignedDemands,
    });
    assert.equal(res.physicalSupply, 2);
    assert.equal(res.unassignedDemand, 1);
    assert.equal(res.remainingSlots, 1);
  });

  it('enforces 2025 driver license A1 displacement rules (2024-12-31 allows 155cc, 2025-01-01 blocks 155cc)', () => {
    const model155 = [{ model_name: 'Exciter 155', displacement: 155, vehicle_type: 'MANUAL_CLUTCH' }];
    const pre2025 = validateCustomerLegalAndLicenseEligibility({
      customer: {
        is_restricted: false,
        kyc_status: 'ORIGINAL_VERIFIED',
        date_of_birth: '2000-01-01',
        license_number: '790123',
        license_class: 'A1',
        license_issue_date: '2024-12-31',
        license_expiry_date: '2030-01-01',
      },
      unpaidDebts: [],
      models: model155,
      pickupAt: '2026-11-10T08:00:00Z',
      returnAt: '2026-11-12T18:00:00Z',
    });
    assert.equal(pre2025.eligible, true);

    const post2025 = validateCustomerLegalAndLicenseEligibility({
      customer: {
        is_restricted: false,
        kyc_status: 'ORIGINAL_VERIFIED',
        date_of_birth: '2000-01-01',
        license_number: '790124',
        license_class: 'A1',
        license_issue_date: '2025-01-01',
        license_expiry_date: '2030-01-01',
      },
      unpaidDebts: [],
      models: model155,
      pickupAt: '2026-11-10T08:00:00Z',
      returnAt: '2026-11-12T18:00:00Z',
    });
    assert.equal(post2025.eligible, false);
    assert.match(post2025.reason || '', /125/);
  });

  it('blocks booking until KYC is complete (PENDING / incomplete PRE_VERIFIED)', () => {
    const base = {
      is_restricted: false,
      id_type: 'CCCD',
      id_number: '079200001234',
      id_front_image_url: 'kyc/front.jpg',
      id_back_image_url: 'kyc/back.jpg',
      date_of_birth: '2000-01-01',
      license_number: '790123',
      license_class: 'A',
      license_expiry_date: '2035-01-01',
      license_image_url: 'kyc/license.jpg',
    };
    const check = (customer: any) =>
      validateCustomerLegalAndLicenseEligibility({
        customer,
        unpaidDebts: [],
        models: [{ model_name: 'Vision', displacement: 110, vehicle_type: 'SCOOTER' }],
        pickupAt: '2026-11-10T08:00:00Z',
        returnAt: '2026-11-12T18:00:00Z',
      }).eligible;
    assert.equal(check({ ...base, kyc_status: 'PENDING' }), false);
    assert.equal(check({ ...base, kyc_status: 'PRE_VERIFIED', license_image_url: null }), false);
    assert.equal(check({ ...base, kyc_status: 'PRE_VERIFIED' }), true);
    // Bằng A1/A/A2 không thời hạn: bỏ trống ngày hết hạn vẫn đủ hồ sơ; bằng quốc tế thì không
    for (const license_class of ['A1', 'A', 'A2']) {
      assert.equal(check({ ...base, kyc_status: 'PRE_VERIFIED', license_class, license_expiry_date: null }), true);
    }
    assert.equal(
      check({ ...base, kyc_status: 'PRE_VERIFIED', license_class: 'INTERNATIONAL', license_expiry_date: null }),
      false,
    );
    assert.equal(check({ ...base, kyc_status: 'ORIGINAL_VERIFIED', id_front_image_url: null }), true);
  });

  it('[NV-06] hộ chiếu phải còn hạn sau ngày trả xe, tính theo ngày Việt Nam', () => {
    const check = (id_expiry_date: string | null, returnAt: string, over: object = {}) =>
      validateCustomerLegalAndLicenseEligibility({
        customer: {
          is_restricted: false,
          kyc_status: 'ORIGINAL_VERIFIED',
          id_type: 'PASSPORT',
          id_expiry_date,
          date_of_birth: '2000-01-01',
          license_class: 'A',
          ...over,
        },
        unpaidDebts: [],
        models: [],
        pickupAt: '2026-11-10T01:00:00Z',
        returnAt,
      });
    const lateEvening = '2026-11-12T16:30:00Z'; // 23:30 ngày 12 giờ Việt Nam
    const afterMidnight = '2026-11-12T17:30:00Z'; // 00:30 ngày 13 giờ Việt Nam

    assert.equal(check('2026-11-11', lateEvening).eligible, false);
    assert.equal(check('2026-11-12', lateEvening).eligible, false);
    assert.equal(check('2026-11-13', lateEvening).eligible, true);
    assert.equal(check('2026-11-13', afterMidnight).eligible, false);
    // Hồ sơ hộ chiếu cũ chưa có ngày: nói rõ thiếu gì, kể cả khi mới duyệt online
    for (const kyc_status of ['ORIGINAL_VERIFIED', 'PRE_VERIFIED']) {
      assert.match(check(null, lateEvening, { kyc_status }).reason || '', /ngày hết hạn hộ chiếu/);
    }
  });

  it('auto-selects highest discount promotion and retains deposit when modification price decreases', () => {
    const best = selectBestPromotion({
      promotions: [
        {
          promotion_id: 'p1',
          code: 'FIXED50K',
          discount_type: 'FIXED_AMOUNT',
          discount_value: 50000,
          min_rental_amount: 200000,
          status: 'ACTIVE',
          start_date: '2026-11-01',
          end_date: '2026-11-30',
          used_count: 0,
        },
        {
          promotion_id: 'p2',
          code: 'PERC20',
          discount_type: 'PERCENTAGE',
          discount_value: 20,
          max_discount_amount: 120000,
          min_rental_amount: 200000,
          status: 'ACTIVE',
          start_date: '2026-11-01',
          end_date: '2026-11-30',
          used_count: 0,
        },
      ],
      totalRentalAmount: 500000,
      rentalDays: 2,
      branchId: 'bA',
      modelIds: ['m1'],
      nowIso: '2026-11-07T00:00:00Z',
    });
    assert.equal(best.promotion_id, 'p2');
    assert.equal(best.discount_amount, 100000);

    const modDecrease = computeModificationDeposit({
      newNetAmount: 400000,
      paidAmount: 150000,
      paidDeposit: 150000,
      depositRate: 0.3,
    });
    assert.equal(modDecrease.deposit_amount, 150000);
    assert.equal(modDecrease.additional_deposit_required, 0);
    assert.equal(modDecrease.remaining_amount, 250000);
  });

  it('BE1-15: a price increase on a paid booking goes into remaining_amount, collected at pickup', () => {
    // Deposit 150k paid on a 500k booking, changed to 700k
    const increase = computeModificationDeposit({
      newNetAmount: 700000,
      paidAmount: 150000,
      paidDeposit: 150000,
      depositRate: 0.3,
    });
    assert.equal(increase.deposit_amount, 150000);
    assert.equal(increase.additional_deposit_required, 0);
    assert.equal(150000 + increase.remaining_amount, 700000);

    // Fully paid 500k booking changed to 700k: only the 200k difference is still owed
    const fullyPaid = computeModificationDeposit({
      newNetAmount: 700000,
      paidAmount: 500000,
      paidDeposit: 150000,
      depositRate: 0.3,
    });
    assert.equal(fullyPaid.remaining_amount, 200000);

    // Booking whose deposit is not paid yet: deposit is 30% of the new price as usual
    const unpaid = computeModificationDeposit({
      newNetAmount: 700000,
      paidAmount: 0,
      paidDeposit: 0,
      depositRate: 0.3,
    });
    assert.equal(unpaid.deposit_amount, 210000);
    assert.equal(unpaid.remaining_amount, 490000);
  });

  it('blocks vehicles reaching default 2000km maintenance ODO threshold when interval is unset (BE1-08)', () => {
    const res = calculateModelSlotAvailability({
      branchId: 'bA',
      modelId: 'm1',
      pickupAt: '2026-11-05T08:00:00Z',
      returnAt: '2026-11-07T18:00:00Z',
      requestedQuantity: 1,
      bufferDays: 1,
      vehicles: [
        {
          vehicle_id: 'v-due',
          model_id: 'm1',
          current_branch_id: 'bA',
          status: 'AVAILABLE',
          odometer: 2000,
          last_maintenance_odo: 0,
          insurance_expiry_date: '2027-12-31',
        },
        {
          vehicle_id: 'v-ok',
          model_id: 'm1',
          current_branch_id: 'bA',
          status: 'AVAILABLE',
          odometer: 1999,
          last_maintenance_odo: 0,
          insurance_expiry_date: '2027-12-31',
        },
      ],
      intervals: [],
      unassignedDemands: [],
    });

    assert.equal(res.physicalSupply, 1);
    assert.equal(res.remainingSlots, 1);
    assert.equal(res.available, true);
  });
});
