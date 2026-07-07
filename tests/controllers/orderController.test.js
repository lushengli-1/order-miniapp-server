require('dotenv').config();

const mockPoolQuery = jest.fn();
const mockConnQuery = jest.fn();
const mockConnection = {
  query: mockConnQuery,
  beginTransaction: jest.fn().mockResolvedValue(),
  commit: jest.fn().mockResolvedValue(),
  rollback: jest.fn().mockResolvedValue(),
  release: jest.fn(),
};

jest.mock('../../src/config/database', () => ({
  query: mockPoolQuery,
  getConnection: jest.fn().mockResolvedValue(mockConnection),
}));

const orderCtrl = require('../../src/controllers/orderController');

beforeEach(() => {
  mockPoolQuery.mockReset();
  mockConnQuery.mockReset();
  mockConnection.beginTransaction.mockClear();
  mockConnection.commit.mockClear();
  mockConnection.rollback.mockClear();
  mockConnection.release.mockClear();
});

function mockReq(overrides = {}) {
  return { user: { id: 1 }, body: {}, params: {}, query: {}, storeId: 1, ...overrides };
}
function mockRes() {
  return { json: jest.fn() };
}

describe('createOrder', () => {
  it('fails when items is empty', async () => {
    await orderCtrl.createOrder(mockReq({ body: { items: [] } }), mockRes());
    // no db calls, just validation failure
  });

  it('creates order with valid items', async () => {
    mockConnQuery
      .mockResolvedValueOnce([[{ id: 1, name: '红烧肉', price: 48, stock: 100, store_id: 1, image: '' }]])
      .mockResolvedValueOnce([{ insertId: 100 }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([]);

    const res = mockRes();
    await orderCtrl.createOrder(mockReq({ body: { items: [{ dish_id: 1, quantity: 2 }], remark: '少辣' } }), res);
    expect(res.json.mock.calls[0][0].code).toBe(0);
    expect(res.json.mock.calls[0][0].data.total_amount).toBe(96);
  });

  it('fails when dish is out of stock', async () => {
    mockConnQuery
      .mockResolvedValueOnce([[{ id: 1, name: '红烧肉', price: 48, stock: 1, store_id: 1, image: '' }]]);

    const res = mockRes();
    await orderCtrl.createOrder(mockReq({ body: { items: [{ dish_id: 1, quantity: 5 }] } }), res);
    expect(mockConnection.rollback).toHaveBeenCalled();
  });
});

describe('getUserOrders', () => {
  it('returns order list with pagination', async () => {
    mockPoolQuery
      .mockResolvedValueOnce([[{ id: 1 }]])
      .mockResolvedValueOnce([[]])
      .mockResolvedValueOnce([[]]);

    const res = mockRes();
    await orderCtrl.getUserOrders(mockReq({ query: { page: '1' } }), res);
    expect(res.json.mock.calls[0][0].code).toBe(0);
  });

  it('filters by status', async () => {
    mockPoolQuery
      .mockResolvedValueOnce([[]]);
    const res = mockRes();
    await orderCtrl.getUserOrders(mockReq({ query: { status: '1' } }), res);
    expect(mockPoolQuery.mock.calls[0][1]).toContain(1);
  });
});

describe('getOrderDetail', () => {
  it('returns order with items and reviews', async () => {
    mockPoolQuery
      .mockResolvedValueOnce([[{ id: 1, order_no: 'DD001', status: 1 }]])
      .mockResolvedValueOnce([[{ dish_id: 1, dish_name: '红烧肉', price: 48, quantity: 1 }]])
      .mockResolvedValueOnce([[{ dish_id: 1, rating: 5, content: '好吃', created_at: '2024-01-01' }]]);

    const res = mockRes();
    await orderCtrl.getOrderDetail(mockReq({ params: { id: 1 } }), res);
    expect(res.json.mock.calls[0][0].data.items[0].review.rating).toBe(5);
  });
});

describe('cancelOrder', () => {
  it('cancels order and restores stock', async () => {
    mockPoolQuery
      .mockResolvedValueOnce([[{ id: 1, status: 0, user_id: 1 }]])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([[{ dish_id: 1, quantity: 2 }]])
      .mockResolvedValueOnce([]);

    const res = mockRes();
    await orderCtrl.cancelOrder(mockReq({ params: { id: 1 } }), res);
    expect(res.json.mock.calls[0][0]).toEqual({ code: 0, data: null, message: '已取消' });
  });

  it('rejects cancel for orders in progress', async () => {
    mockPoolQuery.mockResolvedValueOnce([[{ id: 1, status: 2, user_id: 1 }]]);
    const res = mockRes();
    await orderCtrl.cancelOrder(mockReq({ params: { id: 1 } }), res);
    expect(res.json.mock.calls[0][0]).toEqual({ code: -1, message: '当前状态无法取消' });
  });
});

describe('payOrder', () => {
  it('confirms order', async () => {
    mockPoolQuery
      .mockResolvedValueOnce([[{ id: 1, status: 0, user_id: 1 }]])
      .mockResolvedValueOnce([]);

    const res = mockRes();
    await orderCtrl.payOrder(mockReq({ params: { id: 1 } }), res);
    expect(res.json.mock.calls[0][0]).toEqual({ code: 0, data: { order_id: 1 }, message: '免单成功！' });
  });
});

describe('merchantGetOrders', () => {
  it('returns orders for store', async () => {
    mockPoolQuery.mockResolvedValueOnce([[{ id: 1 }]]);
    const res = mockRes();
    await orderCtrl.merchantGetOrders(mockReq({ query: { page: '1' } }), res);
    expect(res.json.mock.calls[0][0].code).toBe(0);
  });
});

describe('updateOrderStatus', () => {
  it('advances 1->2', async () => {
    mockPoolQuery
      .mockResolvedValueOnce([[{ status: 1 }]])
      .mockResolvedValueOnce([]);

    const res = mockRes();
    await orderCtrl.updateOrderStatus(mockReq({ params: { id: 1 }, body: { status: 2 } }), res);
    expect(res.json.mock.calls[0][0].message).toBe('更新成功');
  });

  it('rejects invalid transition', async () => {
    mockPoolQuery.mockResolvedValueOnce([[{ status: 0 }]]);
    const res = mockRes();
    await orderCtrl.updateOrderStatus(mockReq({ params: { id: 1 }, body: { status: 3 } }), res);
    expect(res.json.mock.calls[0][0]).toEqual({ code: -1, message: '无效的状态变更' });
  });
});

describe('getStatistics', () => {
  it('returns store stats', async () => {
    mockPoolQuery
      .mockResolvedValueOnce([[{ total: 500 }]])
      .mockResolvedValueOnce([[{ count: 10 }]])
      .mockResolvedValueOnce([[{ count: 3 }]])
      .mockResolvedValueOnce([[{ count: 2 }]])
      .mockResolvedValueOnce([[{ count: 15 }]])
      .mockResolvedValueOnce([[]]);

    const res = mockRes();
    await orderCtrl.getStatistics(mockReq({ storeId: 1 }), res);
    expect(res.json.mock.calls[0][0].data.todaySales).toBe(500);
    expect(res.json.mock.calls[0][0].data.pendingOrders).toBe(3);
  });
});
