import { pgrstQuote } from './postgrest-filter';

describe('pgrstQuote', () => {
  it('bọc giá trị thường trong dấu nháy kép', () => {
    expect(pgrstQuote('0909123456')).toBe('"0909123456"');
    expect(pgrstQuote('%Thuận%')).toBe('"%Thuận%"');
  });

  it('giữ dấu phẩy / ngoặc bên trong giá trị, không cho chèn điều kiện mới', () => {
    expect(`phone.eq.${pgrstQuote('1,email.neq.x)')}`).toBe('phone.eq."1,email.neq.x)"');
  });

  it('thoát dấu nháy kép và dấu gạch chéo ngược', () => {
    expect(pgrstQuote('a"b\\c')).toBe('"a\\"b\\\\c"');
  });
});
