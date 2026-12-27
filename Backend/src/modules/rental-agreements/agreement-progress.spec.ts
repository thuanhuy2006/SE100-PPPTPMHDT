import {
  agreementLock,
  agreementStatusAfterReturn,
  canReceiveAtAnyBranch,
} from './agreement-progress';

describe('agreement-progress', () => {
  it('trạng thái hợp đồng sau khi một xe về', () => {
    expect(agreementStatusAfterReturn([], ['i1'])).toBe('COMPLETED');
    // sự cố của xe đã trả không tính
    expect(agreementStatusAfterReturn(['i2'], ['i1'])).toBe('CHECKED_OUT');
    expect(agreementStatusAfterReturn(['i2'], ['i2'])).toBe('INCIDENT_PROCESSING');
    // hồ sơ chưa gắn xe
    expect(agreementStatusAfterReturn(['i2'], [null])).toBe('INCIDENT_PROCESSING');
    expect(agreementStatusAfterReturn(['i2'], [])).toBe('CHECKED_OUT');
  });

  it('khóa bằng lock_version đã đọc', () => {
    expect(agreementLock({ lock_version: 7 })).toEqual({ lock_version: 7 });
    expect(agreementLock({ lock_version: 0 })).toEqual({ lock_version: 0 });
  });

  it('không có lock_version thì không thêm điều kiện', () => {
    expect(agreementLock({})).toEqual({});
    expect(agreementLock({ lock_version: null })).toEqual({});
  });

  it('trạm nào cũng nhận được xe khi xe còn ở ngoài', () => {
    expect(canReceiveAtAnyBranch('CHECKED_OUT')).toBe(true);
    expect(canReceiveAtAnyBranch('INCIDENT_PROCESSING')).toBe(true);
    expect(canReceiveAtAnyBranch('CONFIRMED')).toBe(false);
    expect(canReceiveAtAnyBranch('COMPLETED')).toBe(false);
  });
});
