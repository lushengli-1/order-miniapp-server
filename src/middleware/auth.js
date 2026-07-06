const jwt = require('jsonwebtoken');
const pool = require('../config/database');
require('dotenv').config();

// 验证用户登录
function authRequired(req, res, next) {
  const token = req.headers.authorization?.replace('Bearer ', '');
  if (!token) {
    return res.status(401).json({ code: 401, message: '未登录' });
  }
  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;
    next();
  } catch (err) {
    return res.status(401).json({ code: 401, message: '登录已过期' });
  }
}

// 验证商家身份并解析店铺ID
async function authMerchant(req, res, next) {
  try {
    const token = req.headers.authorization?.replace('Bearer ', '');
    if (!token) {
      return res.status(401).json({ code: 401, message: '未登录' });
    }
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;

    if (req.user.role !== 1) {
      return res.status(403).json({ code: 403, message: '无权限，需要商家身份' });
    }

    const [stores] = await pool.query('SELECT id FROM stores WHERE user_id = ?', [req.user.id]);
    if (stores.length > 0) {
      req.storeId = stores[0].id;
    } else {
      const [defaultStore] = await pool.query('SELECT id FROM stores ORDER BY id DESC LIMIT 1');
      req.storeId = defaultStore.length > 0 ? defaultStore[0].id : null;
    }
    next();
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') {
      return res.status(401).json({ code: 401, message: '登录已过期' });
    }
    console.error('authMerchant error:', err);
    return res.status(500).json({ code: 500, message: '服务器错误' });
  }
}

module.exports = { authRequired, authMerchant };
