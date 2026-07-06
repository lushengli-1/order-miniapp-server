const pool = require('../config/database');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { success, fail } = require('../utils');
require('dotenv').config();

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

// 注册
async function register(req, res) {
  try {
    const { username, password, nickname, role = 0, invite_code } = req.body;
    if (!username || !password) {
      return res.json(fail('用户名和密码不能为空'));
    }
    if (username.length < 2 || password.length < 4) {
      return res.json(fail('用户名至少2位，密码至少4位'));
    }

    // 大厨注册需要邀请码
    if (role === 1) {
      if (!invite_code) return res.json(fail('大厨注册需要邀请码'));
      const [codes] = await pool.query('SELECT id FROM invite_codes WHERE code = ? AND used = 0', [invite_code]);
      if (codes.length === 0) return res.json(fail('邀请码无效或已使用'));
    }

    const [existing] = await pool.query('SELECT id FROM users WHERE openid = ?', [username]);
    if (existing.length > 0) {
      return res.json(fail('用户名已存在'));
    }

    const hashedPwd = hashPassword(password);
    const [result] = await pool.query(
      'INSERT INTO users (openid, password, nickname, role) VALUES (?, ?, ?, ?)',
      [username, hashedPwd, nickname || username, role]
    );

    const userId = result.insertId;
    const user = { id: userId, openid: username, nickname: nickname || username, role };

    // 如果是大厨注册，自动创建店铺
    let storeId = null;
    if (role === 1) {
      const [storeResult] = await pool.query(
        "INSERT INTO stores (user_id, name, notice) VALUES (?, ?, '欢迎光临！')",
        [userId, `${nickname || username}的厨房`]
      );
      storeId = storeResult.insertId;
      // 标记邀请码已使用
      await pool.query('UPDATE invite_codes SET used = 1, used_by = ? WHERE code = ?', [userId, invite_code]);
    }

    const token = jwt.sign(
      { id: userId, openid: user.openid, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json(success({ token, user: { ...user, store_id: storeId } }, '注册成功'));
  } catch (err) {
    console.error('注册失败:', err);
    res.json(fail('注册失败'));
  }
}

// 登录
async function login(req, res) {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.json(fail('用户名和密码不能为空'));
    }

    const [rows] = await pool.query('SELECT * FROM users WHERE openid = ?', [username]);
    if (rows.length === 0) {
      return res.json(fail('用户不存在'));
    }

    const user = rows[0];
    const hashedPwd = hashPassword(password);
    if (user.password !== hashedPwd) {
      return res.json(fail('密码错误'));
    }

    // 查询店铺ID（大厨才有）
    let storeId = null;
    if (user.role === 1) {
      const [stores] = await pool.query('SELECT id FROM stores WHERE user_id = ?', [user.id]);
      storeId = stores.length > 0 ? stores[0].id : null;
    }

    const token = jwt.sign(
      { id: user.id, openid: user.openid, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json(success({
      token,
      user: { id: user.id, nickname: user.nickname, avatar: user.avatar, role: user.role, store_id: storeId }
    }));
  } catch (err) {
    console.error('登录失败:', err);
    res.json(fail('登录失败'));
  }
}

// 获取用户信息
async function getUserInfo(req, res) {
  try {
    const [rows] = await pool.query('SELECT id, openid, nickname, avatar, phone, role FROM users WHERE id = ?', [req.user.id]);
    if (rows.length === 0) return res.json(fail('用户不存在'));

    const user = rows[0];
    let storeId = null;
    if (user.role === 1) {
      const [stores] = await pool.query('SELECT id FROM stores WHERE user_id = ?', [user.id]);
      storeId = stores.length > 0 ? stores[0].id : null;
    }

    res.json(success({ ...user, store_id: storeId }));
  } catch (err) {
    res.json(fail('获取失败'));
  }
}

// 生成邀请码
async function generateInviteCode(req, res) {
  try {
    const code = Math.random().toString(36).slice(2, 8).toUpperCase();
    await pool.query('INSERT INTO invite_codes (code) VALUES (?)', [code]);
    res.json(success({ code }, '邀请码已生成'));
  } catch (err) {
    res.json(fail('生成失败'));
  }
}

// 设置头像（接收 URL 而非文件上传）
async function updateAvatar(req, res) {
  try {
    const { url } = req.body;
    if (!url) return res.json(fail('头像地址不能为空'));
    await pool.query('UPDATE users SET avatar = ? WHERE id = ?', [url, req.user.id]);
    res.json(success({ avatar: url }, '头像更新成功'));
  } catch (err) {
    console.error('更新头像失败:', err);
    res.json(fail('更新失败'));
  }
}

// 更新用户信息（昵称等）
async function updateUserInfo(req, res) {
  try {
    const { nickname } = req.body;
    if (nickname !== undefined) {
      if (!nickname || nickname.length < 1) return res.json(fail('昵称不能为空'));
      await pool.query('UPDATE users SET nickname = ? WHERE id = ?', [nickname, req.user.id]);
    }
    const [users] = await pool.query('SELECT id, nickname, avatar, phone, role FROM users WHERE id = ?', [req.user.id]);
    res.json(success(users[0], '更新成功'));
  } catch (err) {
    console.error('更新用户信息失败:', err);
    res.json(fail('更新失败'));
  }
}

// 微信登录
async function wechatLogin(req, res) {
  try {
    const { code, nickname: rawNickname, avatar } = req.body;
    if (!code) return res.json(fail('登录code不能为空'));

    const appid = process.env.WECHAT_APPID;
    const secret = process.env.WECHAT_SECRET;
    if (!appid || !secret) {
      return res.json(fail('微信登录未配置'));
    }

    const wxRes = await fetch(`https://api.weixin.qq.com/sns/jscode2session?appid=${appid}&secret=${secret}&js_code=${code}&grant_type=authorization_code`);
    const wxData = await wxRes.json();

    if (wxData.errcode) {
      console.error('微信登录失败:', wxData);
      return res.json(fail('微信登录失败'));
    }

    const { openid } = wxData;

    // 查找或创建用户
    const [users] = await pool.query('SELECT * FROM users WHERE openid = ?', [openid]);
    let user;
    let isNew = false;
    if (users.length === 0) {
      isNew = true;
      const nickname = rawNickname || '微信用户';
      const [result] = await pool.query(
        'INSERT INTO users (openid, nickname, avatar, role) VALUES (?, ?, ?, 0)',
        [openid, nickname, avatar || '']
      );
      user = { id: result.insertId, openid, nickname, avatar: avatar || '', role: 0 };
    } else {
      user = users[0];
      // 更新昵称和头像（每次登录同步微信信息）
      if (rawNickname || avatar) {
        await pool.query('UPDATE users SET nickname = ?, avatar = ? WHERE id = ?',
          [rawNickname || user.nickname, avatar || user.avatar, user.id]);
        user.nickname = rawNickname || user.nickname;
        user.avatar = avatar || user.avatar;
      }
    }

    // 查询店铺ID（大厨才有）
    let storeId = null;
    if (user.role === 1) {
      const [stores] = await pool.query('SELECT id FROM stores WHERE user_id = ?', [user.id]);
      storeId = stores.length > 0 ? stores[0].id : null;
    }

    const token = jwt.sign(
      { id: user.id, openid: user.openid, role: user.role },
      process.env.JWT_SECRET,
      { expiresIn: '30d' }
    );

    res.json(success({
      token,
      user: { id: user.id, nickname: user.nickname, avatar: user.avatar, role: user.role, store_id: storeId },
      is_new: isNew
    }));
  } catch (err) {
    console.error('微信登录失败:', err);
    res.json(fail('微信登录失败'));
  }
}

// 新用户补全信息（身份、昵称）
async function setupUser(req, res) {
  try {
    const { role, nickname, invite_code } = req.body;
    const userId = req.user.id;

    // 更新昵称
    if (nickname) {
      await pool.query('UPDATE users SET nickname = ? WHERE id = ?', [nickname, userId]);
    }

    // 升级为大厨
    if (role === 1) {
      if (!invite_code) return res.json(fail('大厨注册需要邀请码'));
      const [codes] = await pool.query('SELECT id FROM invite_codes WHERE code = ? AND used = 0', [invite_code]);
      if (codes.length === 0) return res.json(fail('邀请码无效或已使用'));

      await pool.query('UPDATE users SET role = 1 WHERE id = ?', [userId]);
      await pool.query(
        "INSERT INTO stores (user_id, name, notice) VALUES (?, ?, '欢迎光临！')",
        [userId, `${nickname || '微信用户'}的厨房`]
      );
      await pool.query('UPDATE invite_codes SET used = 1, used_by = ? WHERE code = ?', [userId, invite_code]);
    }

    // 返回更新后的用户
    const [users] = await pool.query('SELECT id, nickname, avatar, phone, role FROM users WHERE id = ?', [userId]);
    const user = users[0];
    let storeId = null;
    if (user.role === 1) {
      const [stores] = await pool.query('SELECT id FROM stores WHERE user_id = ?', [user.id]);
      storeId = stores.length > 0 ? stores[0].id : null;
    }

    res.json(success({
      user: { ...user, store_id: storeId }
    }, '设置成功'));
  } catch (err) {
    console.error('setupUser失败:', err);
    res.json(fail('设置失败'));
  }
}

module.exports = { login, register, getUserInfo, generateInviteCode, updateAvatar, updateUserInfo, wechatLogin, setupUser };
