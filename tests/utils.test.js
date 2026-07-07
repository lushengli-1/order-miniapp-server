const { generateOrderNo, getPagination, success, fail } = require('../src/utils');

describe('success', () => {
  it('returns default success response', () => {
    expect(success()).toEqual({ code: 0, message: 'ok', data: null });
  });
  it('returns success response with data', () => {
    expect(success({ id: 1 }, '操作成功')).toEqual({ code: 0, message: '操作成功', data: { id: 1 } });
  });
});

describe('fail', () => {
  it('returns default fail response', () => {
    expect(fail()).toEqual({ code: -1, message: 'error' });
  });
  it('returns fail response with custom message and code', () => {
    expect(fail('参数错误', 400)).toEqual({ code: 400, message: '参数错误' });
  });
});

describe('getPagination', () => {
  it('returns default pagination when no query params', () => {
    expect(getPagination({})).toEqual({ page: 1, pageSize: 10, offset: 0 });
  });
  it('parses page and pageSize from query', () => {
    expect(getPagination({ page: '3', pageSize: '20' })).toEqual({ page: 3, pageSize: 20, offset: 40 });
  });
  it('clamps pageSize to max 50', () => {
    expect(getPagination({ pageSize: '100' })).toEqual({ page: 1, pageSize: 50, offset: 0 });
  });
  it('ensures minimum page is 1', () => {
    expect(getPagination({ page: '0' })).toEqual({ page: 1, pageSize: 10, offset: 0 });
  });
  it('handles invalid query values', () => {
    expect(getPagination({ page: 'abc', pageSize: 'xyz' })).toEqual({ page: 1, pageSize: 10, offset: 0 });
  });
});

describe('generateOrderNo', () => {
  it('returns order number starting with DD with 20 digits', () => {
    expect(generateOrderNo()).toMatch(/^DD\d{20}$/);
  });
  it('returns unique order numbers', () => {
    const set = new Set(Array.from({ length: 100 }, () => generateOrderNo()));
    expect(set.size).toBe(100);
  });
});
