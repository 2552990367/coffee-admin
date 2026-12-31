'use strict';

const { Errors } = require('./errors');

// 可分配给员工的模块权限（与侧边栏菜单项一一对应）
// 员工管理（员工列表 / 权限管理）不在此列，仅管理员（环境变量内置账号）可用
const MODULES = [
  { key: 'dashboard', label: '工作台' },
  { key: 'daily-stock', label: '每日出入库' },
  { key: 'inventory', label: '库存与成本' },
  { key: 'cost-management', label: '单品成本' },
  { key: 'purchase-analysis', label: '采购管理' },
  { key: 'sales-analysis', label: '商品销量分析' },
  { key: 'coupon-analysis', label: '优惠券及消费分析' },
  { key: 'order-analysis', label: '课消/吧消分析' },
  { key: 'recharge-analysis', label: '充值数据分析' },
  { key: 'coffee-card-analysis', label: '咖啡卡分析' },
  { key: 'bar-marketing-analysis', label: '吧台店庆营销分析' },
];
const MODULE_KEYS = new Set(MODULES.map(m => m.key));
const ADMIN_KEY = '__admin';

// 各数据表 / 写入操作 / 报表所需的模块权限（满足任一即可）
const TABLE_MODULES = {
  Expenses: ['purchase-analysis'],
  Materials: ['cost-management', 'daily-stock'],
  Products: ['cost-management', 'daily-stock'],
  Sales: ['sales-analysis'],
  StockMovements: ['daily-stock'],
  Inventory: ['inventory', 'daily-stock'],
  Types: ['purchase-analysis'],
  Staff: [ADMIN_KEY],
};

const OP_MODULES = {
  upsertExpenses: ['purchase-analysis'], saveExpense: ['purchase-analysis'],
  removeExpense: ['purchase-analysis'], replaceExpenses: ['purchase-analysis'], replaceTypes: ['purchase-analysis'],
  upsertMaterials: ['cost-management'], removeMaterial: ['cost-management'],
  upsertProducts: ['cost-management'], removeProduct: ['cost-management'],
  replaceSales: ['sales-analysis'],
  upsertStockMovements: ['daily-stock'], removeStockMovement: ['daily-stock'],
  upsertInventory: ['inventory'], removeInventory: ['inventory'], replaceInventory: ['inventory'],
  saveStaff: [ADMIN_KEY], removeStaff: [ADMIN_KEY], setStaffPermissions: [ADMIN_KEY],
};

const REPORT_MODULES = {
  'bar-marketing-analysis.json': ['bar-marketing-analysis'],
  'bar-marketing-v2.json': ['bar-marketing-analysis'],
  'coffee-cards.json': ['coffee-card-analysis', 'bar-marketing-analysis'],
  'coupon-analysis.json': ['coupon-analysis'],
  'order-analysis-2025.json': ['order-analysis'],
  'recharge-records.json': ['recharge-analysis'],
  'sample-expenses.json': ['purchase-analysis'],
  'sample-sales.json': ['sales-analysis', 'bar-marketing-analysis'],
};

// bootstrap 返回的数据集合按权限裁剪
const BOOTSTRAP_KEYS = [
  ['Expenses', ['purchase-analysis']],
  ['Materials', ['daily-stock', 'cost-management']],
  ['Products', ['daily-stock', 'cost-management']],
  ['Sales', ['sales-analysis']],
  ['StockMovements', ['daily-stock']],
  ['Inventory', ['inventory', 'daily-stock']],
  ['Types', ['purchase-analysis']],
  ['rawTypes', ['purchase-analysis']],
  ['Staff', [ADMIN_KEY]],
];

function isAdmin(user) {
  return Boolean(user && user.isAdmin);
}

function can(user, moduleKey) {
  if (!user) return false;
  if (moduleKey === 'dashboard') return true; // 工作台对所有已登录员工开放（卡片按权限裁剪）
  if (moduleKey === ADMIN_KEY) return isAdmin(user);
  if (isAdmin(user)) return true;
  const perms = user.permissions;
  if (perms === null || perms === undefined) return true;
  return Array.isArray(perms) && perms.includes(moduleKey);
}

// 由所需模块列表求值：列表为空视为无需校验
function canAny(user, modules) {
  if (!Array.isArray(modules) || modules.length === 0) return true;
  return modules.some(key => can(user, key));
}

function assertModules(user, modules, label) {
  if (canAny(user, modules)) return;
  throw Errors.forbidden(label ? `没有「${label}」模块的访问权限，请联系管理员` : '没有该模块的访问权限，请联系管理员');
}

function moduleLabel(key) {
  if (key === ADMIN_KEY) return '员工管理';
  const hit = MODULES.find(m => m.key === key);
  return hit ? hit.label : key;
}

module.exports = {
  MODULES, MODULE_KEYS, ADMIN_KEY,
  TABLE_MODULES, OP_MODULES, REPORT_MODULES, BOOTSTRAP_KEYS,
  isAdmin, can, canAny, assertModules, moduleLabel,
};
