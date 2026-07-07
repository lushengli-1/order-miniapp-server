require('dotenv').config();

jest.mock('../../src/config/database', () => {
  const mockQuery = jest.fn();
  return { query: mockQuery, mockQuery };
});

const pool = require('../../src/config/database');
const { login, register, generateInviteCode } = require('../../src/controllers/authController');

function mockRes() {
  return { json: jest.fn() };
}

describe('register', () => {
  beforeEach(() => {
    pool.mockQuery.mockReset();
  });

  it('requires username and password', async () => {
    const res = mockRes();
    await register({ body: {} }, res);
    expect(res.json).toHaveBeenCalledWith({ code: -1, message: '用户名和密码不能为空' });
  });

  it('requires minimum length', async () => {
    const res = mockRes();
    await register({ body: { username: 'a', password: '12' } }, res);
    expect(res.json).toHaveBeenCalledWith({ code: -1, message: '用户名至少2位，密码至少4位' });
  });

  it('requires invite code for merchant role', async () => {
    const res = mockRes();
    await register({ body: { username: 'chef', password: '1234', role: 1 } }, res);
    expect(res.json).toHaveBeenCalledWith({ code: -1, message: '大厨注册需要邀请码' });
  });

  it('validates invite code exists and unused', async () => {
    pool.mockQuery.mockResolvedValueOnce([[]]);
    const res = mockRes();
    await register({ body: { username: 'chef', password: '1234', role: 1, invite_code: 'BAD' } }, res);
    expect(res.json).toHaveBeenCalledWith({ code: -1, message: '邀请码无效或已使用' });
  });

  it('rejects duplicate username', async () => {
    pool.mockQuery
      .mockResolvedValueOnce([[{ id: 1 }]]);
    const res = mockRes();
    await register({ body: { username: 'existing', password: '1234' } }, res);
    expect(res.json).toHaveBeenCalledWith({ code: -1, message: '用户名已存在' });
  });

  it('registers a regular user successfully', async () => {
    pool.mockQuery
      .mockResolvedValueOnce([[]]) // no existing user
      .mockResolvedValueOnce([{ insertId: 10 }]) // insert user
      .mockResolvedValueOnce([[]]); // getUserInfo (stores query - not a chef)
    const res = mockRes();
    await register({ body: { username: 'newuser', password: '1234', nickname: 'New' } }, res);
    const call = res.json.mock.calls[0][0];
    expect(call.code).toBe(0);
    expect(call.data.user.id).toBe(10);
    expect(call.data.user.role).toBe(0);
    expect(call.data.user.store_id).toBeNull();
  });

  it('registers a chef with valid invite code', async () => {
    pool.mockQuery
      .mockResolvedValueOnce([[{ id: 99 }]]) // valid invite code
      .mockResolvedValueOnce([[]]) // no existing user
      .mockResolvedValueOnce([{ insertId: 11 }]) // insert user
      .mockResolvedValueOnce([{ insertId: 7 }]) // insert store
      .mockResolvedValueOnce([]); // mark invite code used
    const res = mockRes();
    await register({
      body: { username: 'chef1', password: '1234', nickname: '大厨一号', role: 1, invite_code: 'ABCDEF' }
    }, res);
    const call = res.json.mock.calls[0][0];
    expect(call.code).toBe(0);
    expect(call.data.user.role).toBe(1);
    expect(call.data.user.store_id).toBe(7);
  });
});

describe('login', () => {
  beforeEach(() => {
    pool.mockQuery.mockReset();
  });

  it('requires username and password', async () => {
    const res = mockRes();
    await login({ body: {} }, res);
    expect(res.json).toHaveBeenCalledWith({ code: -1, message: '用户名和密码不能为空' });
  });

  it('rejects non-existent user', async () => {
    pool.mockQuery.mockResolvedValueOnce([[]]);
    const res = mockRes();
    await login({ body: { username: 'nobody', password: '1234' } }, res);
    expect(res.json).toHaveBeenCalledWith({ code: -1, message: '用户不存在' });
  });

  it('rejects wrong password', async () => {
    const crypto = require('crypto');
    const hashed = crypto.createHash('sha256').update('rightpass').digest('hex');
    pool.mockQuery.mockResolvedValueOnce([[{ id: 1, password: hashed, role: 0 }]]);
    const res = mockRes();
    await login({ body: { username: 'user', password: 'wrongpass' } }, res);
    expect(res.json).toHaveBeenCalledWith({ code: -1, message: '密码错误' });
  });

  it('logs in regular user successfully', async () => {
    const crypto = require('crypto');
    const hashed = crypto.createHash('sha256').update('1234').digest('hex');
    pool.mockQuery
      .mockResolvedValueOnce([[{ id: 1, openid: 'user', nickname: 'User', password: hashed, role: 0 }]]);
    const res = mockRes();
    await login({ body: { username: 'user', password: '1234' } }, res);
    const call = res.json.mock.calls[0][0];
    expect(call.code).toBe(0);
    expect(call.data.user.store_id).toBeNull();
  });

  it('logs in chef and finds their store', async () => {
    const crypto = require('crypto');
    const hashed = crypto.createHash('sha256').update('1234').digest('hex');
    pool.mockQuery
      .mockResolvedValueOnce([[{ id: 2, openid: 'chef', nickname: 'Chef', password: hashed, role: 1 }]])
      .mockResolvedValueOnce([[{ id: 5 }]]);
    const res = mockRes();
    await login({ body: { username: 'chef', password: '1234' } }, res);
    const call = res.json.mock.calls[0][0];
    expect(call.code).toBe(0);
    expect(call.data.user.store_id).toBe(5);
  });
});

describe('generateInviteCode', () => {
  beforeEach(() => {
    pool.mockQuery.mockReset();
  });

  it('generates a 6-character invite code', async () => {
    pool.mockQuery.mockResolvedValueOnce([]);
    const res = mockRes();
    await generateInviteCode({}, res);
    const call = res.json.mock.calls[0][0];
    expect(call.code).toBe(0);
    expect(call.data.code).toMatch(/^[A-Z0-9]{6}$/);
  });
});
