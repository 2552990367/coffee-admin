'use strict';

const { Errors } = require('./errors');

// 可分配给角色的模块权限（与侧边栏菜单项一一对应；工作台固定开放）
const MODULES = [
  { key: 'dashboard', label: '工作台', fixed: true },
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
  { key: 'staff', label: '员工管理' },
];
const MODULE_KEYS = new Set(MODULES.map(m => m.key));
const ALL_MODULE_KEYS = MODULES.map(m => m.key);
const STAFF_KEY = 'staff';

// 角色定义：超级管理员为内置管理员（环境变量账号）固定全部权限，其余角色权限可在「权限管理」中调整
const ROLE_DEFS = [
  {
    key: 'super_admin', name: '超级管理员', fixed: true,
    description: '内置管理员账号（服务端环境变量授权），固定拥有全部权限，不可修改或删除',
    defaultPermissions: null,
  },
  {
    key: 'admin', name: '管理员', fixed: false,
    description: '可管理员工与权限，默认开放全部业务模块',
    defaultPermissions: ALL_MODULE_KEYS.slice(),
  },
  {
    key: 'barista', name: '吧台', fixed: false,
    description: '负责吧台每日出入库与库存成本维护',
    defaultPermissions: ['dashboard', 'daily-stock', 'inventory', 'cost-management'],
  },
  {
    key: 'teacher', name: '老师', fixed: false,
    description: '查看经营分析报表，不参与库存与员工管理',
    defaultPermissions: ['dashboard', 'sales-analysis', 'coupon-analysis', 'order-analysis', 'recharge-analysis', 'coffee-card-analysis', 'bar-marketing-analysis'],
  },
];
const ROLE_KEYS = new Set(ROLE_DEFS.map(r => r.key));
// 可分配给普通员工的角色（超级管理员仅限内置账号）
const ASSIGNABLE_ROLE_KEYS = ROLE_DEFS.filter(r => !r.fixed).map(r => r.key);

// 各数据表 / 写入操作 / 报表所需的模块权限（满足任一即可）
const TABLE_MODULES = {
  Expenses: ['purchase-analysis'],
  Materials: ['cost-management', 'daily-stock'],
  Products: ['cost-management', 'daily-stock'],
  Sales: ['sales-analysis'],
  StockMovements: ['daily-stock'],
  Inventory: ['inventory', 'daily-stock'],
  Types: ['purchase-analysis'],
  Staff: [STAFF_KEY],
  Roles: [STAFF_KEY],
};

const OP_MODULES = {
  upsertExpenses: ['purchase-analysis'], saveExpense: ['purchase-analysis'],
  removeExpense: ['purchase-analysis'], replaceExpenses: ['purchase-analysis'], replaceTypes: ['purchase-analysis'],
  upsertMaterials: ['cost-management'], removeMaterial: ['cost-management'],
  upsertProducts: ['cost-management'], removeProduct: ['cost-management'],
  replaceSales: ['sales-analysis'],
  upsertStockMovements: ['daily-stock'], removeStockMovement: ['daily-stock'],
  upsertInventory: ['inventory'], removeInventory: ['inventory'], replaceInventory: ['inventory'],
  saveStaff: [STAFF_KEY], removeStaff: [STAFF_KEY], saveRolePermissions: [STAFF_KEY],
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
  ['Staff', [STAFF_KEY]],
  ['Roles', [STAFF_KEY]],
];

// 内置管理员（环境变量账号，source='env'）
function isAdmin(user) {
  return Boolean(user && user.isAdmin);
}

function can(user, moduleKey) {
  if (!user) return false;
  if (moduleKey === 'dashboard') return true; // 工作台对所有已登录员工开放（卡片按权限裁剪）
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
  if (key === STAFF_KEY) return '员工管理';
  const hit = MODULES.find(m => m.key === key);
  return hit ? hit.label : key;
}

module.exports = {
  MODULES, MODULE_KEYS, ALL_MODULE_KEYS, STAFF_KEY,
  ROLE_DEFS, ROLE_KEYS, ASSIGNABLE_ROLE_KEYS,
  TABLE_MODULES, OP_MODULES, REPORT_MODULES, BOOTSTRAP_KEYS,
  isAdmin, can, canAny, assertModules, moduleLabel,
};
