const express = require('express');
const multer = require('multer');
const path = require('path');
const { authRequired, authOptional, authMerchant } = require('../middleware/auth');
const authController = require('../controllers/authController');
const dishController = require('../controllers/dishController');
const cartController = require('../controllers/cartController');
const orderController = require('../controllers/orderController');

const router = express.Router();

// 文件上传配置
const storage = multer.diskStorage({
  destination: path.join(__dirname, '../../../uploads'),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `${Date.now()}_${Math.random().toString(36).slice(2, 8)}${ext}`);
  }
});
const upload = multer({ storage, limits: { fileSize: 5 * 1024 * 1024 } });

// ===== 用户认证 =====
router.post('/auth/register', authController.register);
router.post('/auth/login', authController.login);
router.post('/auth/wechat/login', authController.wechatLogin);
router.get('/auth/userinfo', authRequired, authController.getUserInfo);
router.post('/auth/avatar/update', authRequired, authController.updateAvatar);
router.post('/auth/userinfo/update', authRequired, authController.updateUserInfo);
router.post('/auth/setup', authRequired, authController.setupUser);

// ===== 邀请码 =====
router.post('/admin/invite-code/generate', authController.generateInviteCode);

// ===== 店铺 & 菜品（公开） =====
router.get('/store/:storeId?', dishController.getStoreInfo);
router.get('/categories/:storeId?', dishController.getCategories);
router.get('/dishes/:storeId?', dishController.getDishes);
router.get('/dishes/recommend/:storeId?', dishController.getRecommendedDishes);
router.get('/dishes/search/:storeId?', dishController.searchDishes);
router.get('/dish/:id', authOptional, dishController.getDishDetail);
router.get('/dishes/popular/:storeId?', dishController.getPopularDishes);

// ===== 购物车（需登录） =====
router.get('/cart', authRequired, cartController.getCart);
router.post('/cart/add', authRequired, cartController.addToCart);
router.post('/cart/update', authRequired, cartController.updateCart);
router.post('/cart/clear', authRequired, cartController.clearCart);

// ===== 订单（用户端） =====
router.post('/order/create', authRequired, orderController.createOrder);
router.post('/order/:id/pay', authRequired, orderController.payOrder);
router.get('/order/list', authRequired, orderController.getUserOrders);
router.get('/order/:id', authRequired, orderController.getOrderDetail);
router.post('/order/:id/cancel', authRequired, orderController.cancelOrder);

// ===== 收藏 =====
router.get('/favorites', authRequired, dishController.getFavorites);
router.post('/favorite/add', authRequired, dishController.addFavorite);
router.post('/favorite/remove', authRequired, dishController.removeFavorite);

// ===== 朋友推荐 =====
router.post('/dish/:id/recommend', authRequired, dishController.toggleRecommendation);

// ===== 评价 =====
router.post('/review/add', authRequired, dishController.addReview);
router.get('/reviews/:dishId', dishController.getDishReviews);
router.get('/reviews/stats/:storeId?', dishController.getReviewStats);

// ===== 商家端 =====
router.get('/merchant/statistics', authMerchant, orderController.getStatistics);

// 图片上传
router.post('/upload/image', authRequired, upload.single('image'), dishController.uploadImage);

// 菜品管理
router.get('/merchant/dishes/:storeId?', authMerchant, dishController.merchantGetDishes);
router.post('/merchant/dish/add/:storeId?', authMerchant, dishController.addDish);
router.post('/merchant/dish/update/:id', authMerchant, dishController.updateDish);
router.post('/merchant/dish/delete/:id', authMerchant, dishController.deleteDish);

// 分类管理
router.get('/merchant/categories/:storeId?', authMerchant, dishController.merchantGetCategories);
router.post('/merchant/category/add/:storeId?', authMerchant, dishController.addCategory);
router.post('/merchant/category/update/:id', authMerchant, dishController.updateCategory);
router.post('/merchant/category/delete/:id', authMerchant, dishController.deleteCategory);

// 店铺管理
router.post('/merchant/store/update/:storeId?', authMerchant, dishController.updateStore);

// 订单管理
router.get('/merchant/orders', authMerchant, orderController.merchantGetOrders);
router.get('/merchant/reviews', authMerchant, dishController.merchantGetReviews);
router.post('/merchant/order/:id/status', authMerchant, orderController.updateOrderStatus);

module.exports = router;
