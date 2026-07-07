require('dotenv').config();

const mockQuery = jest.fn();
jest.mock('../../src/config/database', () => ({ query: mockQuery, mockQuery }));

const pool = require('../../src/config/database');
const dishCtrl = require('../../src/controllers/dishController');

beforeEach(() => { mockQuery.mockReset(); });

function mockReq(overrides = {}) {
  return { user: { id: 1 }, body: {}, params: {}, query: {}, file: null, ...overrides };
}
function mockRes() {
  return { json: jest.fn() };
}

describe('getStoreInfo', () => {
  it('returns store info', async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 1, name: 'lucky私厨' }]]);
    await dishCtrl.getStoreInfo(mockReq({ params: { storeId: 1 } }), mockRes());
    // just check no crash
  });
  it('defaults to store 1', async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 1 }]]);
    await dishCtrl.getStoreInfo(mockReq({ params: {} }), mockRes());
    expect(mockQuery.mock.calls[0][1]).toEqual([1]);
  });
});

describe('getCategories', () => {
  it('returns categories for store', async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 1, name: '川湘菜' }]]);
    const res = mockRes();
    await dishCtrl.getCategories(mockReq({ params: { storeId: 1 } }), res);
    expect(res.json.mock.calls[0][0].data).toHaveLength(1);
  });
});

describe('getDishes', () => {
  it('only returns status=1 dishes', async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 1, name: '红烧肉', status: 1 }]]);
    await dishCtrl.getDishes(mockReq({ params: { storeId: 1 }, query: {} }), mockRes());
    expect(mockQuery.mock.calls[0][0]).toContain('WHERE store_id = ? AND status = 1');
  });
  it('filters by category', async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    await dishCtrl.getDishes(mockReq({ params: { storeId: 1 }, query: { category_id: '2' } }), mockRes());
    expect(mockQuery.mock.calls[0][0]).toContain('AND category_id = ?');
    expect(mockQuery.mock.calls[0][1]).toEqual([1, '2']);
  });
});

describe('searchDishes', () => {
  it('searches by keyword', async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 1, name: '红烧肉' }]]);
    await dishCtrl.searchDishes(mockReq({ params: { storeId: 1 }, query: { keyword: '红烧' } }), mockRes());
    expect(mockQuery.mock.calls[0][1]).toEqual([1, '%红烧%']);
  });
});

describe('merchantGetDishes', () => {
  it('returns all dishes with category name', async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 1, name: '红烧肉', category_name: '川湘菜' }]]);
    const res = mockRes();
    await dishCtrl.merchantGetDishes(mockReq({ storeId: 1 }), res);
    expect(res.json.mock.calls[0][0].data).toHaveLength(1);
  });
});

describe('addDish', () => {
  it('uses req.storeId', async () => {
    mockQuery.mockResolvedValueOnce([{ insertId: 10 }]);
    await dishCtrl.addDish(mockReq({ storeId: 5, body: { name: '新菜', price: 20, category_id: 1 } }), mockRes());
    expect(mockQuery.mock.calls[0][1][0]).toBe(5);
  });
});

describe('deleteCategory', () => {
  it('deletes category and its dishes', async () => {
    mockQuery.mockResolvedValueOnce([]);
    mockQuery.mockResolvedValueOnce([]);
    await dishCtrl.deleteCategory(mockReq({ params: { id: 3 } }), mockRes());
    expect(mockQuery.mock.calls[0][0]).toContain('DELETE FROM dishes');
    expect(mockQuery.mock.calls[1][0]).toContain('DELETE FROM categories');
  });
});

describe('favorites', () => {
  it('adds favorite', async () => {
    mockQuery.mockResolvedValueOnce([]);
    const res = mockRes();
    await dishCtrl.addFavorite(mockReq({ body: { dish_id: 1 } }), res);
    expect(res.json.mock.calls[0][0].message).toBe('已收藏');
  });
  it('removes favorite', async () => {
    mockQuery.mockResolvedValueOnce([]);
    const res = mockRes();
    await dishCtrl.removeFavorite(mockReq({ body: { dish_id: 1 } }), res);
    expect(res.json.mock.calls[0][0].message).toBe('已取消收藏');
  });
});

describe('addReview', () => {
  it('rejects invalid rating', async () => {
    const res = mockRes();
    await dishCtrl.addReview(mockReq({ body: { dish_id: 1, order_id: 1, rating: 6 } }), res);
    expect(res.json.mock.calls[0][0]).toEqual({ code: -1, message: '参数不完整' });
  });
  it('adds valid review', async () => {
    mockQuery.mockResolvedValueOnce([[]]);
    mockQuery.mockResolvedValueOnce([]);
    const res = mockRes();
    await dishCtrl.addReview(mockReq({ body: { dish_id: 1, order_id: 1, rating: 5, content: '好吃' } }), res);
    expect(res.json.mock.calls[0][0].message).toBe('评价成功');
  });
  it('rejects duplicate review', async () => {
    mockQuery.mockResolvedValueOnce([[{ id: 1 }]]);
    const res = mockRes();
    await dishCtrl.addReview(mockReq({ body: { dish_id: 1, order_id: 1, rating: 5 } }), res);
    expect(res.json.mock.calls[0][0]).toEqual({ code: -1, message: '已评价过该菜品' });
  });
});
