const pool = require('../config/database');
const { success, fail } = require('../utils');

// 未指定店铺ID时取最新创建的店铺
async function getDefaultStoreId() {
  const [rows] = await pool.query('SELECT id FROM stores ORDER BY id DESC LIMIT 1');
  return rows.length > 0 ? rows[0].id : null;
}

// 获取店铺信息
async function getStoreInfo(req, res) {
  try {
    const storeId = req.params.storeId || await getDefaultStoreId();
    if (!storeId) return res.json(fail('还没有菜单，请主人先创建菜单'));
    const [rows] = await pool.query('SELECT * FROM stores WHERE id = ?', [storeId]);
    if (rows.length === 0) return res.json(fail('店铺不存在'));
    res.json(success(rows[0]));
  } catch (err) {
    res.json(fail('获取失败'));
  }
}

// 更新店铺信息
async function updateStore(req, res) {
  try {
    const storeId = req.storeId;
    const { name, phone, address, notice, status } = req.body;
    await pool.query(
      'UPDATE stores SET name = ?, phone = ?, address = ?, notice = ?, status = ? WHERE id = ?',
      [name, phone, address, notice, status ?? 1, storeId]
    );
    res.json(success(null, '保存成功'));
  } catch (err) {
    res.json(fail('保存失败'));
  }
}

// 获取菜品分类
async function getCategories(req, res) {
  try {
    const storeId = req.params.storeId || await getDefaultStoreId();
    const [rows] = await pool.query('SELECT * FROM categories WHERE store_id = ? ORDER BY sort ASC', [storeId]);
    res.json(success(rows));
  } catch (err) {
    res.json(fail('获取分类失败'));
  }
}

// 获取菜品列表（支持按分类筛选）
async function getDishes(req, res) {
  try {
    const storeId = req.params.storeId || await getDefaultStoreId();
    const categoryId = req.query.category_id;
    let query = `SELECT d.*,
      (SELECT COUNT(*) FROM dish_recommendations dr WHERE dr.dish_id = d.id) AS recommend_count
      FROM dishes d WHERE d.store_id = ? AND d.status = 1`;
    const params = [storeId];

    if (categoryId) {
      query += ' AND d.category_id = ?';
      params.push(categoryId);
    }
    query += ' ORDER BY d.sort ASC, d.id ASC';

    const [rows] = await pool.query(query, params);
    res.json(success(rows));
  } catch (err) {
    res.json(fail('获取菜品失败'));
  }
}

// 获取推荐菜品
async function getRecommendedDishes(req, res) {
  try {
    const storeId = req.params.storeId || await getDefaultStoreId();
    const [rows] = await pool.query(
      `SELECT d.*,
        (SELECT COUNT(*) FROM dish_recommendations dr WHERE dr.dish_id = d.id) AS recommend_count
        FROM dishes d WHERE d.store_id = ? AND d.status = 1 AND d.is_recommend = 1 ORDER BY d.sales DESC LIMIT 6`,
      [storeId]
    );
    res.json(success(rows));
  } catch (err) {
    res.json(fail('获取推荐菜品失败'));
  }
}

// 搜索菜品
async function searchDishes(req, res) {
  try {
    const storeId = req.params.storeId || await getDefaultStoreId();
    const keyword = req.query.keyword || '';
    const [rows] = await pool.query(
      `SELECT d.*,
        (SELECT COUNT(*) FROM dish_recommendations dr WHERE dr.dish_id = d.id) AS recommend_count
        FROM dishes d WHERE d.store_id = ? AND d.status = 1 AND d.name LIKE ? ORDER BY d.sales DESC`,
      [storeId, `%${keyword}%`]
    );
    res.json(success(rows));
  } catch (err) {
    res.json(fail('搜索失败'));
  }
}

// 获取单个菜品详情
async function getDishDetail(req, res) {
  try {
    const { id } = req.params;
    const [rows] = await pool.query(
      `SELECT d.*,
        (SELECT COUNT(*) FROM dish_recommendations dr WHERE dr.dish_id = d.id) AS recommend_count
        FROM dishes d WHERE d.id = ? AND d.status = 1`,
      [id]
    );
    if (rows.length === 0) return res.json(fail('菜品不存在'));

    const dish = rows[0];
    dish.recommended = false;
    dish.can_recommend = false;

    if (req.user) {
      const [recs] = await pool.query(
        'SELECT id FROM dish_recommendations WHERE user_id = ? AND dish_id = ?',
        [req.user.id, id]
      );
      dish.recommended = recs.length > 0;

      // 只有这道菜出现在已完成（status 3）的预约里，才可以推荐
      const [eaten] = await pool.query(
        `SELECT 1 FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE o.user_id = ? AND o.status = 3 AND oi.dish_id = ? LIMIT 1`,
        [req.user.id, id]
      );
      dish.can_recommend = eaten.length > 0;
    }

    res.json(success(dish));
  } catch (err) {
    res.json(fail('获取失败'));
  }
}

// 获取热门菜品（大家都爱）
async function getPopularDishes(req, res) {
  try {
    const storeId = req.params.storeId || await getDefaultStoreId();
    const limit = parseInt(req.query.limit) || 10;

    const [rows] = await pool.query(`
      SELECT d.*,
        (SELECT COUNT(*) FROM dish_recommendations dr WHERE dr.dish_id = d.id) AS recommend_count,
        COALESCE(f.cnt, 0) as fav_count,
        COALESCE(r.avg_rating, 0) as avg_rating,
        COALESCE(r.review_count, 0) as review_count,
        (COALESCE(f.cnt, 0) * 2 + COALESCE(r.review_count, 0) + COALESCE(r.avg_rating, 0)) as popularity
      FROM dishes d
      LEFT JOIN (SELECT dish_id, COUNT(*) as cnt FROM favorites GROUP BY dish_id) f ON d.id = f.dish_id
      LEFT JOIN (SELECT dish_id, AVG(rating) as avg_rating, COUNT(*) as review_count FROM reviews GROUP BY dish_id) r ON d.id = r.dish_id
      WHERE d.store_id = ? AND d.status = 1
      ORDER BY popularity DESC
      LIMIT ?
    `, [storeId, limit]);

    res.json(success(rows));
  } catch (err) {
    res.json(fail('获取失败'));
  }
}

// 朋友推荐：吃过且预约已完成才可推荐，再点一次取消
async function toggleRecommendation(req, res) {
  try {
    const userId = req.user.id;
    const dishId = req.params.id;

    const [dishes] = await pool.query('SELECT id FROM dishes WHERE id = ? AND status = 1', [dishId]);
    if (dishes.length === 0) return res.json(fail('菜品不存在或已下架'));

    const [eaten] = await pool.query(
      `SELECT 1 FROM orders o
       JOIN order_items oi ON oi.order_id = o.id
       WHERE o.user_id = ? AND o.status = 3 AND oi.dish_id = ? LIMIT 1`,
      [userId, dishId]
    );
    if (eaten.length === 0) return res.json(fail('等你尝过这道菜再推荐'));

    const [existing] = await pool.query(
      'SELECT id FROM dish_recommendations WHERE user_id = ? AND dish_id = ?',
      [userId, dishId]
    );

    let recommended;
    if (existing.length > 0) {
      await pool.query('DELETE FROM dish_recommendations WHERE user_id = ? AND dish_id = ?', [userId, dishId]);
      recommended = false;
    } else {
      await pool.query('INSERT INTO dish_recommendations (user_id, dish_id) VALUES (?, ?)', [userId, dishId]);
      recommended = true;
    }

    const [counts] = await pool.query(
      'SELECT COUNT(*) as count FROM dish_recommendations WHERE dish_id = ?',
      [dishId]
    );

    res.json(success({ recommended, count: counts[0].count }, recommended ? '已推荐' : '已取消推荐'));
  } catch (err) {
    console.error('推荐失败:', err);
    res.json(fail('操作失败'));
  }
}

// ====== 商家端 ======

// 商家获取所有菜品（含下架）
async function merchantGetDishes(req, res) {
  try {
    const storeId = req.storeId;
    const [rows] = await pool.query(
      'SELECT d.*, c.name as category_name FROM dishes d LEFT JOIN categories c ON d.category_id = c.id WHERE d.store_id = ? ORDER BY d.sort ASC, d.id ASC',
      [storeId]
    );
    res.json(success(rows));
  } catch (err) {
    res.json(fail('获取菜品失败'));
  }
}

// 单张图片上传
async function uploadImage(req, res) {
  if (!req.file) return res.json(fail('请选择图片'));
  res.json(success({ url: `/uploads/${req.file.filename}` }));
}

// 添加菜品
async function addDish(req, res) {
  try {
    const storeId = req.storeId;
    const { category_id, name, price, original_price, description, recipe, unit, stock, sort, is_recommend, image } = req.body;

    const [result] = await pool.query(
      'INSERT INTO dishes (store_id, category_id, name, image, price, original_price, description, recipe, unit, stock, sort, is_recommend) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [storeId, category_id, name, image || '', price, original_price || 0, description || '', recipe || null, unit || '份', stock || 999, sort || 0, is_recommend || 0]
    );
    res.json(success({ id: result.insertId }, '添加成功'));
  } catch (err) {
    console.error('添加菜品失败:', err.message);
    res.json(fail('添加失败'));
  }
}

// 更新菜品
async function updateDish(req, res) {
  try {
    const { id } = req.params;
    const { category_id, name, price, original_price, description, recipe, unit, stock, status, sort, is_recommend, image: bodyImage } = req.body;

    let imageSql = '';
    const params = [category_id, name, price, original_price || 0, description || '', recipe || null, unit || '份', stock || 0, status ?? 1, sort || 0, is_recommend || 0];
    if (bodyImage) {
      imageSql = ', image = ?';
      params.push(bodyImage);
    }

    params.push(id);

    await pool.query(
      `UPDATE dishes SET category_id = ?, name = ?, price = ?, original_price = ?, description = ?, recipe = ?, unit = ?, stock = ?, status = ?, sort = ?, is_recommend = ?${imageSql} WHERE id = ?`,
      params
    );
    res.json(success(null, '更新成功'));
  } catch (err) {
    console.error('更新菜品失败:', err.message);
    res.json(fail('更新失败'));
  }
}

// 删除菜品
async function deleteDish(req, res) {
  try {
    const { id } = req.params;
    await pool.query('DELETE FROM dishes WHERE id = ?', [id]);
    res.json(success(null, '删除成功'));
  } catch (err) {
    res.json(fail('删除失败'));
  }
}

// 商家管理分类
async function merchantGetCategories(req, res) {
  try {
    const storeId = req.storeId;
    const [rows] = await pool.query('SELECT * FROM categories WHERE store_id = ? ORDER BY sort ASC', [storeId]);
    res.json(success(rows));
  } catch (err) {
    res.json(fail('获取分类失败'));
  }
}

async function addCategory(req, res) {
  try {
    const storeId = req.storeId;
    const { name, sort } = req.body;
    const [result] = await pool.query('INSERT INTO categories (store_id, name, sort) VALUES (?, ?, ?)', [storeId, name, sort || 0]);
    res.json(success({ id: result.insertId }, '添加成功'));
  } catch (err) {
    res.json(fail('添加失败'));
  }
}

async function updateCategory(req, res) {
  try {
    const { id } = req.params;
    const { name, sort } = req.body;
    if (sort !== undefined) {
      await pool.query('UPDATE categories SET name = ?, sort = ? WHERE id = ?', [name, sort, id]);
    } else {
      await pool.query('UPDATE categories SET name = ? WHERE id = ?', [name, id]);
    }
    res.json(success(null, '更新成功'));
  } catch (err) {
    res.json(fail('更新失败'));
  }
}

async function deleteCategory(req, res) {
  try {
    const { id } = req.params;
    // 同时删除该分类下的所有菜品
    await pool.query('DELETE FROM dishes WHERE category_id = ?', [id]);
    await pool.query('DELETE FROM categories WHERE id = ?', [id]);
    res.json(success(null, '删除成功'));
  } catch (err) {
    res.json(fail('删除失败'));
  }
}

module.exports = {
  getStoreInfo, updateStore, getCategories, getDishes, getRecommendedDishes, searchDishes, getDishDetail, getPopularDishes,
  toggleRecommendation,
  merchantGetDishes, addDish, updateDish, deleteDish, uploadImage,
  merchantGetCategories, addCategory, updateCategory, deleteCategory,
  getFavorites, addFavorite, removeFavorite,
  addReview, getDishReviews, merchantGetReviews, getReviewStats
};

// ====== 收藏 ======

async function getFavorites(req, res) {
  try {
    const userId = req.user.id;
    const [rows] = await pool.query(
      `SELECT d.*, f.id as favorite_id,
        (SELECT COUNT(*) FROM dish_recommendations dr WHERE dr.dish_id = d.id) AS recommend_count
       FROM favorites f JOIN dishes d ON f.dish_id = d.id WHERE f.user_id = ? ORDER BY f.created_at DESC`,
      [userId]
    );
    res.json(success(rows));
  } catch (err) {
    res.json(fail('获取收藏失败'));
  }
}

async function addFavorite(req, res) {
  try {
    const userId = req.user.id;
    const { dish_id } = req.body;
    await pool.query('INSERT IGNORE INTO favorites (user_id, dish_id) VALUES (?, ?)', [userId, dish_id]);
    res.json(success(null, '已收藏'));
  } catch (err) {
    res.json(fail('收藏失败'));
  }
}

async function removeFavorite(req, res) {
  try {
    const userId = req.user.id;
    const { dish_id } = req.body;
    await pool.query('DELETE FROM favorites WHERE user_id = ? AND dish_id = ?', [userId, dish_id]);
    res.json(success(null, '已取消收藏'));
  } catch (err) {
    res.json(fail('操作失败'));
  }
}

// ====== 评价 ======

async function addReview(req, res) {
  try {
    const userId = req.user.id;
    const { dish_id, order_id, rating, content } = req.body;
    if (!dish_id || !order_id || !rating || rating < 1 || rating > 5) {
      return res.json(fail('参数不完整'));
    }
    const [existing] = await pool.query('SELECT id FROM reviews WHERE user_id = ? AND order_id = ? AND dish_id = ?', [userId, order_id, dish_id]);
    if (existing.length > 0) {
      return res.json(fail('已评价过该菜品'));
    }
    await pool.query(
      'INSERT INTO reviews (dish_id, user_id, order_id, rating, content) VALUES (?, ?, ?, ?, ?)',
      [dish_id, userId, order_id, rating, content || null]
    );
    res.json(success(null, '评价成功'));
  } catch (err) {
    res.json(fail('评价失败'));
  }
}

async function getDishReviews(req, res) {
  try {
    const { dishId } = req.params;
    const [rows] = await pool.query(
      'SELECT r.*, u.nickname, u.avatar FROM reviews r LEFT JOIN users u ON r.user_id = u.id WHERE r.dish_id = ? ORDER BY r.created_at DESC',
      [dishId]
    );
    const [[{ avg }]] = await pool.query('SELECT COALESCE(ROUND(AVG(rating), 1), 0) as avg FROM reviews WHERE dish_id = ?', [dishId]);
    res.json(success({ list: rows, avg_rating: avg }));
  } catch (err) {
    res.json(fail('获取评价失败'));
  }
}

async function merchantGetReviews(req, res) {
  try {
    const storeId = req.storeId;
    const [rows] = await pool.query(
      `SELECT r.*, d.name as dish_name, u.nickname FROM reviews r
       JOIN dishes d ON r.dish_id = d.id
       LEFT JOIN users u ON r.user_id = u.id
       WHERE d.store_id = ? ORDER BY r.created_at DESC`,
      [storeId]
    );
    res.json(success(rows));
  } catch (err) {
    res.json(fail('获取评价失败'));
  }
}

// 获取评价统计（按菜品聚合）
async function getReviewStats(req, res) {
  try {
    const storeId = req.params.storeId || await getDefaultStoreId();
    const [rows] = await pool.query(
      `SELECT r.dish_id, COUNT(*) as count, ROUND(AVG(r.rating), 1) as avg_rating
       FROM reviews r JOIN dishes d ON r.dish_id = d.id
       WHERE d.store_id = ? GROUP BY r.dish_id`,
      [storeId]
    );
    res.json(success(rows));
  } catch (err) {
    res.json(fail('获取评价统计失败'));
  }
}
