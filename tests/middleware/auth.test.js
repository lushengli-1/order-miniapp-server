const jwt = require('jsonwebtoken');
require('dotenv').config();

const mockQuery = jest.fn();
jest.mock('../../src/config/database', () => ({ query: mockQuery, mockQuery }));

const { authRequired, authMerchant } = require('../../src/middleware/auth');
const pool = require('../../src/config/database');

beforeEach(() => { mockQuery.mockReset(); });

function mockReqRes() {
  const req = { headers: {} };
  const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  return { req, res, next };
}

describe('authRequired', () => {
  it('returns 401 when no token provided', () => {
    const { req, res, next } = mockReqRes();
    authRequired(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ code: 401, message: '未登录' });
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 401 when token is invalid', () => {
    const { req, res, next } = mockReqRes();
    req.headers.authorization = 'Bearer bad-token';
    authRequired(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ code: 401, message: '登录已过期' });
  });

  it('calls next when token is valid', () => {
    const { req, res, next } = mockReqRes();
    const payload = { id: 1, openid: 'testuser', role: 0 };
    req.headers.authorization = `Bearer ${jwt.sign(payload, process.env.JWT_SECRET)}`;
    authRequired(req, res, next);
    expect(req.user.id).toBe(1);
    expect(next).toHaveBeenCalled();
  });
});

describe('authMerchant', () => {
  it('returns 401 when no token', async () => {
    const { req, res, next } = mockReqRes();
    await authMerchant(req, res, next);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('returns 403 when user is not merchant role', async () => {
    const { req, res, next } = mockReqRes();
    req.headers.authorization = `Bearer ${jwt.sign({ id: 2, role: 0 }, process.env.JWT_SECRET)}`;
    await authMerchant(req, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it('sets req.storeId and calls next for valid merchant', async () => {
    const { req, res, next } = mockReqRes();
    req.headers.authorization = `Bearer ${jwt.sign({ id: 1, role: 1 }, process.env.JWT_SECRET)}`;
    await authMerchant(req, res, next);
    expect(req.storeId).toBe(1);
    expect(next).toHaveBeenCalled();
  });
});
