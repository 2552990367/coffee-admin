'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { Errors } = require('./errors');
const { hashPassword, parsePermissions } = require('./auth');
const { MODULE_KEYS, ROLE_DEFS, ROLE_KEYS, ASSIGNABLE_ROLE_KEYS } = require('./permissions');

const REPORT_NAMES = new Set([
  'bar-marketing-analysis.json',
  'bar-marketing-v2.json',
  'coffee-cards.json',
  'coupon-analysis.json',
  'order-analysis-2025.json',
  'recharge-records.json',
  'sample-expenses.json',
  'sample-sales.json',
]);

const SCHEMA = `
create table if not exists coffee_materials(
  id text primary key, name text, unit text, unit_cost real, created_at text, updated_at text
);
create table if not exists coffee_products(
  id text primary key, name text, group_name text, regular_price real, cost_price real,
  recipes text, created_at text, updated_at text
);
create table if not exists coffee_expenses(
  id text primary key, paid_on text, primary_type text, secondary_type text, tertiary_type text,
  store_name text, channel text, buyer text, item_name text, amount real, source_name text,
  details text, created_at text, updated_at text
);
create table if not exists coffee_expense_types(
  id text primary key, parent_id text references coffee_expense_types(id), name text,
  level integer, sort_order integer, keywords text, created_at text, updated_at text
);
create table if not exists coffee_sales_records(
  id text primary key, sales_month text, product_name text, specification text, store_name text,
  category text, sales_quantity real, sales_amount real, return_quantity real, refund_amount real,
  net_sales_quantity real, net_sales_amount real, created_at text, updated_at text
);
create table if not exists coffee_stock_movements(
  id text primary key, moved_on text not null, direction text not null,
  product_code text, product_name text not null, specification text, unit text,
  quantity real not null, unit_price real, amount real, receiver text, receiver_id text, note text,
  inventory_id text,
  created_at text, updated_at text
);
create index if not exists idx_stock_movements_moved_on on coffee_stock_movements(moved_on);
create table if not exists coffee_inventory_items(
  id text primary key,
  sort_order integer,
  zone text not null,
  name text not null,
  material_category text,
  barcode text,
  spec text,
  min_sale_qty text,
  unit text,
  quantity real,
  quantity_unit text,
  purchase_price real,
  sale_price real,
  stock_value real,
  wholesale_price real,
  member_price text,
  member_discount text,
  points_item text,
  stock_max real,
  stock_min real,
  label_print text,
  brand text,
  supplier text,
  production_date text,
  shelf_life text,
  pinyin_code text,
  custom1 text,
  custom2 text,
  is_weighed text,
  is_scaled text,
  is_counted text,
  scale_code text,
  product_status text,
  description text,
  no_stock text,
  created_at text,
  updated_at text
);
create index if not exists idx_inventory_zone on coffee_inventory_items(zone);
create table if not exists report_documents(
  name text primary key, payload text not null, updated_at text not null
);
create table if not exists app_users(
  id text primary key, username text unique not null, password_hash text not null,
  display_name text, phone text, role text, permissions text, source text, created_at text, updated_at text
);
create table if not exists app_roles(
  key text primary key, name text not null, description text, permissions text,
  fixed integer not null default 0, sort_order integer, updated_at text
);
create table if not exists sessions(
  token_hash text primary key, user_id text not null references app_users(id),
  expires_at text not null, created_at text
);
create table if not exists import_audit(
  id integer primary key autoincrement, imported_at text not null,
  origin text, exported_at text, counts_json text not null, checksums_json text not null
);
`;

const parseJson = (value, fallback) => {
  try { return value === null || value === undefined ? fallback : JSON.parse(value); }
  catch { return fallback; }
};
const num = v => Number(v || 0);
const str = v => v === undefined || v === null ? '' : String(v);

function createDataStore(dbPath) {
  const file = path.resolve(dbPath);
  if (!fs.existsSync(file)) {
    throw new Error(`独立数据库不存在：${file}。请先运行 node scripts/import-real-data.js --source <导出目录>`);
  }
  const db = new DatabaseSync(file);
  db.exec('pragma foreign_keys = on;');
  db.exec(SCHEMA);
  // 旧库迁移：每日出入库增加「关联库存商品」与「收货人员工ID」字段
  const stockCols = db.prepare('pragma table_info(coffee_stock_movements)').all().map(c => c.name);
  if (!stockCols.includes('inventory_id')) db.exec('alter table coffee_stock_movements add column inventory_id text;');
  if (!stockCols.includes('receiver_id')) db.exec('alter table coffee_stock_movements add column receiver_id text;');
  // 旧记录回填收货人员工ID：仅当收货人文本与某账号登录名完全一致时绑定，避免同名误绑
  db.exec(`update coffee_stock_movements
    set receiver_id = (select id from app_users u where u.username = coffee_stock_movements.receiver)
    where (receiver_id is null or receiver_id = '')
      and receiver is not null and receiver <> ''
      and exists (select 1 from app_users u where u.username = coffee_stock_movements.receiver);`);
  // 旧库迁移：员工管理（手机号、角色、权限、来源）
  const userCols = db.prepare('pragma table_info(app_users)').all().map(c => c.name);
  for (const [col, def] of [['phone', 'text'], ['role', 'text'], ['permissions', 'text'], ['source', 'text'], ['updated_at', 'text']]) {
    if (!userCols.includes(col)) db.exec(`alter table app_users add column ${col} ${def};`);
  }
  // 角色种子数据：仅在缺失时写入，不覆盖已调整过的角色权限
  {
    const nowSeed = new Date().toISOString();
    const insertRole = db.prepare('insert into app_roles(key,name,description,permissions,fixed,sort_order,updated_at) values(?,?,?,?,?,?,?)');
    ROLE_DEFS.forEach((def, index) => {
      if (db.prepare('select key from app_roles where key = ?').get(def.key)) return;
      insertRole.run(def.key, def.name, def.description, def.defaultPermissions === null ? null : JSON.stringify(def.defaultPermissions),
        def.fixed ? 1 : 0, index, nowSeed);
    });
    // 下线已移除的角色（如原「老师」）：其员工改回「吧台」并强制重新登录
    const roleKeys = ROLE_DEFS.map(r => r.key);
    const removed = db.prepare(`select key from app_roles where key not in (${roleKeys.map(() => '?').join(',')})`).all(...roleKeys);
    if (removed.length) {
      const keys = removed.map(r => r.key);
      const ph = keys.map(() => '?').join(',');
      db.prepare(`update app_users set role = 'barista', updated_at = ? where role in (${ph})`).run(nowSeed, ...keys);
      db.prepare(`delete from sessions where user_id in (select id from app_users where role in (${ph}))`).run(...keys);
      db.prepare(`delete from app_roles where key in (${ph})`).run(...keys);
    }
    // 旧账号补齐角色：环境变量账号 → 超级管理员；其他历史员工 → 管理员（保持原有全部权限体验）
    db.exec("update app_users set role = 'super_admin' where source = 'env' and (role is null or role = '');");
    db.exec("update app_users set role = 'admin' where coalesce(source, '') <> 'env' and (role is null or role = '');");
  }

  const expenseFromDb = x => ({
    id: x.id,
    date: x.paid_on,
    month: String(x.paid_on || '').slice(0, 7),
    type: x.primary_type,
    secondaryType: x.secondary_type || '',
    tertiaryType: x.tertiary_type || '',
    store: x.store_name,
    channel: x.channel,
    buyer: x.buyer,
    item: x.item_name,
    amount: num(x.amount),
    source: x.source_name || '',
    details: parseJson(x.details, []),
  });
  const expenseToDb = x => ({
    id: String(x.id),
    paid_on: str(x.date),
    primary_type: str(x.type) || '未分类',
    secondary_type: str(x.secondaryType),
    tertiary_type: str(x.tertiaryType),
    store_name: str(x.store) || '未注明',
    channel: str(x.channel) || '未注明',
    buyer: str(x.buyer) || '未注明',
    item_name: str(x.item) || '未注明',
    amount: num(x.amount),
    source_name: str(x.source),
    details: Array.isArray(x.details) ? x.details : [],
  });
  const materialFromDb = x => ({ id: x.id, name: x.name, unit: x.unit, cost: num(x.unit_cost), updatedAt: x.updated_at });
  const materialToDb = x => ({ id: String(x.id), name: str(x.name), unit: str(x.unit), unit_cost: num(x.cost) });
  const productFromDb = x => ({
    id: x.id, name: x.name, group: x.group_name, price: num(x.regular_price), cost: num(x.cost_price),
    recipes: parseJson(x.recipes, []), updatedAt: x.updated_at,
  });
  const productToDb = x => ({
    id: String(x.id), name: str(x.name), group_name: str(x.group), regular_price: num(x.price),
    cost_price: num(x.cost), recipes: Array.isArray(x.recipes) ? x.recipes : [],
  });
  const saleFromDb = x => ({
    id: x.id, month: x.sales_month, productName: x.product_name, spec: x.specification || '',
    salesUnit: x.store_name, category: x.category || '', salesQuantity: num(x.sales_quantity),
    salesAmount: num(x.sales_amount), returnQuantity: num(x.return_quantity), refundAmount: num(x.refund_amount),
    netSalesQuantity: num(x.net_sales_quantity), netSalesAmount: num(x.net_sales_amount),
  });
  const saleToDb = x => ({
    id: String(x.id || crypto.randomUUID()),
    sales_month: str(x.month || x.salesMonth),
    product_name: str(x.productName || x.product_name),
    specification: str(x.spec || x.specification),
    store_name: str(x.salesUnit || x.store_name),
    category: str(x.category),
    sales_quantity: num(x.salesQuantity ?? x.sales_quantity),
    sales_amount: num(x.salesAmount ?? x.sales_amount),
    return_quantity: num(x.returnQuantity ?? x.return_quantity),
    refund_amount: num(x.refundAmount ?? x.refund_amount),
    net_sales_quantity: num(x.netSalesQuantity ?? x.net_sales_quantity),
    net_sales_amount: num(x.netSalesAmount ?? x.net_sales_amount),
  });

  // 已关联库存商品的出入库记录：编码/名称/规格/单位以库存与成本（coffee_inventory_items）为准
  // 收货人：保存了员工 ID（receiver_id）的记录实时读取该员工当前「员工名称」，员工改名后历史记录自动同步；
  // 未保存 ID 的旧记录（如历史手填「吕庆庆」）保持原收货人文本
  const receiverDisplayName = x => {
    if (x.receiver_id && x.recv_username !== null && x.recv_username !== undefined) {
      return String(x.recv_display_name || '').trim() || x.recv_username;
    }
    return x.receiver || '';
  };
  const stockFromDb = x => {
    const linked = Boolean(x.inventory_id) && x.inv_name !== null && x.inv_name !== undefined;
    return {
      id: x.id, date: x.moved_on, direction: x.direction,
      inventoryId: x.inventory_id || '',
      code: linked ? (x.inv_barcode || '') : (x.product_code || ''),
      name: linked ? x.inv_name : x.product_name,
      spec: linked ? (x.inv_spec || '') : (x.specification || ''),
      unit: linked ? (x.inv_unit || '') : (x.unit || ''),
      quantity: num(x.quantity), unitPrice: num(x.unit_price),
      amount: num(x.amount), receiverId: x.receiver_id || '', receiver: receiverDisplayName(x), note: x.note || '',
    };
  };
  const stockToDb = x => ({
    id: String(x.id || crypto.randomUUID()),
    moved_on: str(x.date),
    direction: str(x.direction) === '出库' ? '出库' : '入库',
    product_code: str(x.code),
    product_name: str(x.name || x.productName) || '未注明',
    specification: str(x.spec || x.specification),
    unit: str(x.unit),
    quantity: num(x.quantity ?? x.qty),
    unit_price: num(x.unitPrice ?? x.unit_price),
    amount: num(x.amount),
    receiver: str(x.receiver),
    note: str(x.note || x.source),
  });

  const inventoryFromDb = x => ({
    id: x.id,
    sortOrder: x.sort_order === null || x.sort_order === undefined ? null : Number(x.sort_order),
    zone: x.zone || '',
    name: x.name || '',
    materialCategory: x.material_category || '',
    barcode: x.barcode || '',
    spec: x.spec || '',
    minSaleQty: x.min_sale_qty || '',
    unit: x.unit || '',
    quantity: x.quantity === null || x.quantity === undefined ? null : Number(x.quantity),
    quantityUnit: x.quantity_unit || '',
    purchasePrice: x.purchase_price === null || x.purchase_price === undefined ? null : Number(x.purchase_price),
    salePrice: x.sale_price === null || x.sale_price === undefined ? null : Number(x.sale_price),
    stockValue: x.stock_value === null || x.stock_value === undefined ? null : Number(x.stock_value),
    wholesalePrice: x.wholesale_price === null || x.wholesale_price === undefined ? null : Number(x.wholesale_price),
    memberPrice: x.member_price || '',
    memberDiscount: x.member_discount || '',
    pointsItem: x.points_item || '',
    stockMax: x.stock_max === null || x.stock_max === undefined ? null : Number(x.stock_max),
    stockMin: x.stock_min === null || x.stock_min === undefined ? null : Number(x.stock_min),
    labelPrint: x.label_print || '',
    brand: x.brand || '',
    supplier: x.supplier || '',
    productionDate: x.production_date || '',
    shelfLife: x.shelf_life || '',
    pinyinCode: x.pinyin_code || '',
    custom1: x.custom1 || '',
    custom2: x.custom2 || '',
    isWeighed: x.is_weighed || '',
    isScaled: x.is_scaled || '',
    isCounted: x.is_counted || '',
    scaleCode: x.scale_code || '',
    productStatus: x.product_status || '',
    description: x.description || '',
    noStock: x.no_stock || '',
    updatedAt: x.updated_at || '',
  });
  const optionalNum = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  const inventoryToDb = x => ({
    id: String(x.id || crypto.randomUUID()),
    sort_order: optionalNum(x.sortOrder),
    zone: str(x.zone) || '吧台库存',
    name: str(x.name) || '未命名',
    material_category: str(x.materialCategory),
    barcode: str(x.barcode),
    spec: str(x.spec),
    min_sale_qty: str(x.minSaleQty),
    unit: str(x.unit),
    quantity: optionalNum(x.quantity),
    quantity_unit: str(x.quantityUnit),
    purchase_price: optionalNum(x.purchasePrice),
    sale_price: optionalNum(x.salePrice),
    stock_value: optionalNum(x.stockValue),
    wholesale_price: optionalNum(x.wholesalePrice),
    member_price: str(x.memberPrice),
    member_discount: str(x.memberDiscount),
    points_item: str(x.pointsItem),
    stock_max: optionalNum(x.stockMax),
    stock_min: optionalNum(x.stockMin),
    label_print: str(x.labelPrint),
    brand: str(x.brand),
    supplier: str(x.supplier),
    production_date: str(x.productionDate),
    shelf_life: str(x.shelfLife),
    pinyin_code: str(x.pinyinCode),
    custom1: str(x.custom1),
    custom2: str(x.custom2),
    is_weighed: str(x.isWeighed),
    is_scaled: str(x.isScaled),
    is_counted: str(x.isCounted),
    scale_code: str(x.scaleCode),
    product_status: str(x.productStatus),
    description: str(x.description),
    no_stock: str(x.noStock),
  });

  const INVENTORY_COLUMNS = [
    'id', 'sort_order', 'zone', 'name', 'material_category', 'barcode', 'spec', 'min_sale_qty',
    'unit', 'quantity', 'quantity_unit', 'purchase_price', 'sale_price', 'stock_value',
    'wholesale_price', 'member_price', 'member_discount', 'points_item', 'stock_max', 'stock_min',
    'label_print', 'brand', 'supplier', 'production_date', 'shelf_life', 'pinyin_code', 'custom1',
    'custom2', 'is_weighed', 'is_scaled', 'is_counted', 'scale_code', 'product_status',
    'description', 'no_stock', 'created_at', 'updated_at',
  ];
  const inventoryValues = (r, now) => INVENTORY_COLUMNS.map(col => (col === 'created_at' || col === 'updated_at' ? now : r[col]));

  function listInventory() {
    return db.prepare('select * from coffee_inventory_items order by sort_order asc nulls last, created_at asc').all().map(inventoryFromDb);
  }

  function listRoles() {
    return db.prepare('select key,name,description,permissions,fixed,sort_order,updated_at from app_roles order by sort_order asc').all().map(row => ({
      key: row.key,
      name: row.name,
      description: row.description || '',
      fixed: Boolean(row.fixed) || row.key === 'super_admin',
      permissions: row.key === 'super_admin' ? null : (parsePermissions(row.permissions) || []),
      updatedAt: row.updated_at || '',
    }));
  }

  // 员工列表：不下发密码哈希；权限以所属角色为准；内置管理员（source=env）排在最前并标记 builtin
  function listStaff() {
    const roles = new Map(listRoles().map(r => [r.key, r]));
    return db.prepare(`select id,username,display_name,phone,role,source,created_at,updated_at
      from app_users order by case when source = 'env' then 0 else 1 end, created_at asc`).all().map(row => {
      const builtin = row.source === 'env';
      const roleKey = builtin ? 'super_admin' : (roles.has(row.role) ? row.role : 'barista');
      const role = roles.get(roleKey) || { key: 'barista', name: '吧台', permissions: [] };
      return {
        id: row.id,
        username: row.username,
        displayName: row.display_name || '',
        phone: row.phone || (/^1[3-9]\d{9}$/.test(row.username) ? row.username : ''),
        role: role.key,
        roleName: role.name,
        permissions: role.key === 'super_admin' ? null : (role.permissions || []),
        source: row.source || 'staff',
        builtin,
        createdAt: row.created_at || '',
        updatedAt: row.updated_at || '',
      };
    });
  }

  function normalizeRolePermissions(list) {
    if (!Array.isArray(list)) throw Errors.badRequest('权限格式不正确');
    const out = [...new Set(list.map(String))].filter(k => MODULE_KEYS.has(k));
    if (!out.includes('dashboard')) out.unshift('dashboard');
    return out;
  }

  function listTypes() {
    const rows = db.prepare('select * from coffee_expense_types order by sort_order asc, level asc').all();
    const roots = rows.filter(x => x.level === 1);
    const seconds = rows.filter(x => x.level === 2);
    const thirds = rows.filter(x => x.level === 3);
    return roots.map(root => ({
      name: root.name,
      children: seconds.filter(x => x.parent_id === root.id).map(second => ({
        name: second.name,
        children: thirds.filter(x => x.parent_id === second.id)
          .map(x => ({ name: x.name, keywords: parseJson(x.keywords, []) })),
      })),
    }));
  }

  function listRawTypes() {
    return db.prepare('select * from coffee_expense_types order by sort_order asc, level asc').all()
      .map(x => ({ ...x, keywords: parseJson(x.keywords, []) }));
  }

  function bootstrap() {
    const expenses = db.prepare('select * from coffee_expenses order by paid_on asc').all().map(expenseFromDb);
    const materials = db.prepare('select * from coffee_materials order by created_at asc').all().map(materialFromDb);
    const products = db.prepare('select * from coffee_products order by created_at asc').all().map(productFromDb);
    const sales = db.prepare('select * from coffee_sales_records order by sales_month asc').all().map(saleFromDb);
    const stockMovements = db.prepare(`select m.*, i.name as inv_name, i.barcode as inv_barcode, i.spec as inv_spec, i.unit as inv_unit,
        ru.username as recv_username, ru.display_name as recv_display_name
      from coffee_stock_movements m left join coffee_inventory_items i on i.id = m.inventory_id
      left join app_users ru on ru.id = m.receiver_id
      order by m.moved_on desc, m.created_at desc`).all().map(stockFromDb);
    const inventory = listInventory();
    const types = listTypes();
    const rawTypes = listRawTypes();
    const staff = listStaff();
    const roles = listRoles();
    const audit = db.prepare('select imported_at,origin,exported_at,counts_json from import_audit order by id desc limit 1').get();
    return {
      mode: 'real',
      Expenses: expenses,
      Materials: materials,
      Products: products,
      Sales: sales,
      StockMovements: stockMovements,
      Inventory: inventory,
      Types: types,
      rawTypes,
      Staff: staff,
      Roles: roles,
      audit: audit ? {
        importedAt: audit.imported_at,
        origin: audit.origin,
        exportedAt: audit.exported_at,
        counts: parseJson(audit.counts_json, {}),
      } : null,
    };
  }

  function getReport(name) {
    if (!REPORT_NAMES.has(name)) throw Errors.notFound('报表不存在');
    const row = db.prepare('select payload from report_documents where name = ?').get(name);
    if (!row) throw Errors.notFound('报表数据尚未导入');
    return row.payload;
  }

  function reportNames() {
    return [...REPORT_NAMES];
  }

  function requireRecords(records, max = 10000) {
    if (!Array.isArray(records)) throw Errors.badRequest('records 必须是数组');
    if (records.length > max) throw Errors.badRequest(`单次写入记录数不得超过 ${max} 条`);
    return records;
  }

  function mutate(op, payload, user) {
    const now = new Date().toISOString();
    const records = payload?.records;
    const id = payload?.id;
    switch (op) {
      case 'upsertExpenses': {
        const rows = requireRecords(records, 5000).map(expenseToDb);
        const stmt = db.prepare(`insert into coffee_expenses(
          id,paid_on,primary_type,secondary_type,tertiary_type,store_name,channel,buyer,item_name,amount,source_name,details,created_at,updated_at
        ) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        on conflict(id) do update set paid_on=excluded.paid_on,primary_type=excluded.primary_type,
          secondary_type=excluded.secondary_type,tertiary_type=excluded.tertiary_type,
          store_name=excluded.store_name,channel=excluded.channel,buyer=excluded.buyer,
          item_name=excluded.item_name,amount=excluded.amount,source_name=excluded.source_name,
          details=excluded.details,updated_at=excluded.updated_at`);
        db.exec('begin immediate;');
        try {
          for (const r of rows) stmt.run(r.id, r.paid_on, r.primary_type, r.secondary_type, r.tertiary_type,
            r.store_name, r.channel, r.buyer, r.item_name, r.amount, r.source_name, JSON.stringify(r.details), now, now);
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: rows.length };
      }
      case 'saveExpense': {
        const r = expenseToDb(records?.[0] || payload?.record || {});
        return mutate('upsertExpenses', { records: [r] });
      }
      case 'removeExpense': {
        db.prepare('delete from coffee_expenses where id = ?').run(String(id || ''));
        return { ok: true };
      }
      case 'replaceExpenses': {
        const rows = requireRecords(records, 10000).map(expenseToDb);
        db.exec('begin immediate;');
        try {
          db.exec("delete from coffee_expenses where paid_on >= '1900-01-01';");
          const stmt = db.prepare(`insert into coffee_expenses(
            id,paid_on,primary_type,secondary_type,tertiary_type,store_name,channel,buyer,item_name,amount,source_name,details,created_at,updated_at
          ) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
          for (const r of rows) stmt.run(r.id, r.paid_on, r.primary_type, r.secondary_type, r.tertiary_type,
            r.store_name, r.channel, r.buyer, r.item_name, r.amount, r.source_name, JSON.stringify(r.details), now, now);
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: rows.length };
      }
      case 'replaceTypes': {
        const tree = requireRecords(records, 500);
        db.exec('begin immediate;');
        try {
          db.exec('delete from coffee_expense_types;');
          let order = 0;
          const stmt = db.prepare('insert into coffee_expense_types(id,parent_id,name,level,sort_order,keywords,created_at,updated_at) values(?,?,?,?,?,?,?,?)');
          const insertLevel = (nodes, level, parentId) => {
            for (const node of nodes) {
              order += 1;
              const nodeId = crypto.randomUUID();
              stmt.run(nodeId, parentId, String(node.name || ''), level, order,
                JSON.stringify(Array.isArray(node.keywords) ? node.keywords : []), now, now);
              if (Array.isArray(node.children) && node.children.length) insertLevel(node.children, level + 1, nodeId);
            }
          };
          insertLevel(tree, 1, null);
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: order };
      }
      case 'upsertMaterials': {
        const rows = requireRecords(records, 2000).map(materialToDb);
        const stmt = db.prepare(`insert into coffee_materials(id,name,unit,unit_cost,created_at,updated_at)
          values(?,?,?,?,?,?) on conflict(id) do update set name=excluded.name,unit=excluded.unit,
          unit_cost=excluded.unit_cost,updated_at=excluded.updated_at`);
        db.exec('begin immediate;');
        try {
          for (const r of rows) stmt.run(r.id, r.name, r.unit, r.unit_cost, now, now);
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: rows.length };
      }
      case 'removeMaterial': {
        db.prepare('delete from coffee_materials where id = ?').run(String(id || ''));
        return { ok: true };
      }
      case 'upsertProducts': {
        const rows = requireRecords(records, 2000).map(productToDb);
        const stmt = db.prepare(`insert into coffee_products(id,name,group_name,regular_price,cost_price,recipes,created_at,updated_at)
          values(?,?,?,?,?,?,?,?) on conflict(id) do update set name=excluded.name,group_name=excluded.group_name,
          regular_price=excluded.regular_price,cost_price=excluded.cost_price,recipes=excluded.recipes,updated_at=excluded.updated_at`);
        db.exec('begin immediate;');
        try {
          for (const r of rows) stmt.run(r.id, r.name, r.group_name, r.regular_price, r.cost_price, JSON.stringify(r.recipes), now, now);
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: rows.length };
      }
      case 'removeProduct': {
        db.prepare('delete from coffee_products where id = ?').run(String(id || ''));
        return { ok: true };
      }
      case 'replaceSales': {
        const rows = requireRecords(records, 10000).map(saleToDb);
        db.exec('begin immediate;');
        try {
          db.exec('delete from coffee_sales_records;');
          const stmt = db.prepare(`insert into coffee_sales_records(
            id,sales_month,product_name,specification,store_name,category,sales_quantity,sales_amount,
            return_quantity,refund_amount,net_sales_quantity,net_sales_amount,created_at,updated_at
          ) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
          for (const r of rows) stmt.run(r.id, r.sales_month, r.product_name, r.specification, r.store_name, r.category,
            r.sales_quantity, r.sales_amount, r.return_quantity, r.refund_amount, r.net_sales_quantity,
            r.net_sales_amount, now, now);
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: rows.length };
      }
      case 'upsertStockMovements': {
        const rows = requireRecords(records, 2000).map(r => ({ ...stockToDb(r), inventory_id: str(r.inventoryId ?? r.inventory_id) }));
        // 以库存与成本为准：关联了库存商品时，编码/名称/规格/单位全部取自库存表，忽略前端传入值
        const invStmt = db.prepare('select id,name,spec,unit,barcode,purchase_price,sale_price from coffee_inventory_items where id = ?');
        const invByName = db.prepare('select id,name,spec,unit,barcode,purchase_price,sale_price from coffee_inventory_items where name = ? order by sort_order asc nulls last limit 1');
        const stmt = db.prepare(`insert into coffee_stock_movements(
          id,moved_on,direction,product_code,product_name,specification,unit,quantity,unit_price,amount,receiver,receiver_id,note,inventory_id,created_at,updated_at
        ) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        on conflict(id) do update set moved_on=excluded.moved_on,direction=excluded.direction,
          product_code=excluded.product_code,product_name=excluded.product_name,
          specification=excluded.specification,unit=excluded.unit,quantity=excluded.quantity,
          unit_price=excluded.unit_price,amount=excluded.amount,receiver=excluded.receiver,
          receiver_id=excluded.receiver_id,note=excluded.note,inventory_id=excluded.inventory_id,updated_at=excluded.updated_at`);
        // 收货人：新记录保存当前登录员工的 ID（同时存一份姓名快照兜底），显示时按员工 ID 实时读取员工名称（改名自动同步）；
        // 编辑已有记录保留原收货人（有员工 ID 保留 ID 并刷新姓名快照；无 ID 的历史记录保留原文本），不可修改
        const forcedUserId = user && user.id ? String(user.id) : '';
        const forcedReceiverName = user && user.receiverName ? String(user.receiverName) : '';
        const prevReceiverStmt = db.prepare('select receiver, receiver_id from coffee_stock_movements where id = ?');
        const receiverUserStmt = db.prepare('select username, display_name from app_users where id = ?');
        db.exec('begin immediate;');
        try {
          for (const r of rows) {
            const prev = prevReceiverStmt.get(r.id);
            if (prev) {
              if (prev.receiver_id) {
                r.receiver_id = prev.receiver_id;
                const ru = receiverUserStmt.get(prev.receiver_id);
                r.receiver = ru ? ((String(ru.display_name || '').trim()) || ru.username) : (prev.receiver || '');
              } else if (prev.receiver) {
                r.receiver_id = null;
                r.receiver = prev.receiver;
              } else if (forcedUserId) {
                r.receiver_id = forcedUserId;
                r.receiver = forcedReceiverName || r.receiver;
              } else {
                r.receiver_id = null;
              }
            } else if (forcedUserId) {
              r.receiver_id = forcedUserId;
              r.receiver = forcedReceiverName || r.receiver;
            } else {
              r.receiver_id = null;
            }
            let inv = null;
            if (r.inventory_id) {
              inv = invStmt.get(r.inventory_id) || null;
              if (!inv) throw Errors.badRequest('所选库存商品不存在，请重新选择');
            } else {
              inv = invByName.get(r.product_name) || null;
              if (inv) r.inventory_id = inv.id;
            }
            if (inv) {
              r.product_code = inv.barcode || '';
              r.product_name = inv.name;
              r.specification = inv.spec || '';
              r.unit = inv.unit || '';
              // 单价同样以库存与成本为准（优先进货价，其次销售价），金额按 数量 × 单价 计算
              const invPrice = inv.purchase_price !== null && inv.purchase_price !== undefined
                ? Number(inv.purchase_price)
                : (inv.sale_price !== null && inv.sale_price !== undefined ? Number(inv.sale_price) : 0);
              r.unit_price = Number.isFinite(invPrice) ? invPrice : 0;
              r.amount = Math.round((Number(r.quantity) || 0) * r.unit_price * 100) / 100;
            }
            stmt.run(r.id, r.moved_on, r.direction, r.product_code,
              r.product_name, r.specification, r.unit, r.quantity, r.unit_price, r.amount,
              r.receiver, r.receiver_id || null, r.note, r.inventory_id || null, now, now);
          }
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: rows.length };
      }
      case 'removeStockMovement': {
        db.prepare('delete from coffee_stock_movements where id = ?').run(String(id || ''));
        return { ok: true };
      }
      case 'upsertInventory': {
        const rows = requireRecords(records, 2000).map(inventoryToDb);
        const updates = INVENTORY_COLUMNS.filter(col => col !== 'id' && col !== 'created_at')
          .map(col => `${col}=excluded.${col}`).join(',');
        const stmt = db.prepare(`insert into coffee_inventory_items(${INVENTORY_COLUMNS.join(',')})
          values(${INVENTORY_COLUMNS.map(() => '?').join(',')})
          on conflict(id) do update set ${updates}`);
        db.exec('begin immediate;');
        try {
          for (const r of rows) stmt.run(...inventoryValues(r, now));
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: rows.length };
      }
      case 'removeInventory': {
        db.prepare('delete from coffee_inventory_items where id = ?').run(String(id || ''));
        return { ok: true };
      }
      // ---------- 员工管理 / 角色权限 ----------
      case 'saveStaff': {
        const displayName = str(payload?.displayName).trim();
        const phone = str(payload?.phone).trim();
        const password = str(payload?.password);
        if (!displayName) throw Errors.badRequest('请填写员工名称');
        if (displayName.length > 40) throw Errors.badRequest('员工名称不能超过 40 个字');
        if (!/^1[3-9]\d{9}$/.test(phone)) throw Errors.badRequest('请填写正确的 11 位手机号');
        const existing = id ? db.prepare('select * from app_users where id = ?').get(String(id)) : null;
        if (id && !existing) throw Errors.notFound('员工不存在');
        if (existing && existing.source === 'env') throw Errors.forbidden('内置管理员账号不可修改');
        const clash = db.prepare('select id from app_users where username = ? and id <> ?').get(phone, existing ? existing.id : '');
        if (clash) throw Errors.badRequest('该手机号已存在，请更换手机号');
        if (!existing && !password) throw Errors.badRequest('请填写登录密码');
        if (password && (password.length < 6 || password.length > 100)) throw Errors.badRequest('密码长度需为 6-100 位');
        const roleInput = str(payload?.role).trim();
        const requireAssignableRole = value => {
          if (!ROLE_KEYS.has(value) || !ASSIGNABLE_ROLE_KEYS.includes(value)) {
            throw Errors.badRequest('请选择有效的角色（管理员 / 吧台）');
          }
          return value;
        };
        if (existing) {
          const keepRole = ASSIGNABLE_ROLE_KEYS.includes(existing.role) ? existing.role : 'admin';
          const role = roleInput ? requireAssignableRole(roleInput) : keepRole;
          const roleChanged = role !== keepRole || role !== existing.role;
          if (password) {
            db.prepare('update app_users set username = ?, phone = ?, display_name = ?, role = ?, password_hash = ?, updated_at = ? where id = ?')
              .run(phone, phone, displayName, role, hashPassword(password), now, existing.id);
          } else {
            db.prepare('update app_users set username = ?, phone = ?, display_name = ?, role = ?, updated_at = ? where id = ?')
              .run(phone, phone, displayName, role, now, existing.id);
          }
          // 角色或密码变更后让该员工重新登录，确保新权限立即生效
          if (roleChanged || password) db.prepare('delete from sessions where user_id = ?').run(existing.id);
          return { ok: true, id: existing.id, role };
        }
        const role = roleInput ? requireAssignableRole(roleInput) : 'barista';
        const newId = crypto.randomUUID();
        db.prepare(`insert into app_users(id,username,password_hash,display_name,phone,role,permissions,source,created_at,updated_at)
          values(?,?,?,?,?,?,?,?,?,?)`)
          .run(newId, phone, hashPassword(password), displayName, phone, role, null, 'staff', now, now);
        return { ok: true, id: newId, role };
      }
      case 'removeStaff': {
        const user = db.prepare('select * from app_users where id = ?').get(String(id || ''));
        if (!user) throw Errors.notFound('员工不存在');
        if (user.source === 'env') throw Errors.forbidden('内置管理员账号不可删除');
        db.exec('begin immediate;');
        try {
          db.prepare('delete from sessions where user_id = ?').run(user.id);
          db.prepare('delete from app_users where id = ?').run(user.id);
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true };
      }
      case 'saveRolePermissions': {
        const key = str(payload?.key).trim();
        const role = db.prepare('select * from app_roles where key = ?').get(key);
        if (!role) throw Errors.notFound('角色不存在');
        if (role.fixed || key === 'super_admin') throw Errors.forbidden('超级管理员固定拥有全部权限，不可修改');
        const perms = normalizeRolePermissions(payload?.permissions);
        db.prepare('update app_roles set permissions = ?, updated_at = ? where key = ?')
          .run(JSON.stringify(perms), now, key);
        // 角色权限变更后，该角色下员工需重新登录，确保新权限立即生效
        db.prepare("delete from sessions where user_id in (select id from app_users where role = ? and coalesce(source, '') <> 'env')").run(key);
        return { ok: true, key, permissions: perms };
      }
      case 'replaceInventory': {
        const rows = requireRecords(records, 5000).map(inventoryToDb);
        const stmt = db.prepare(`insert into coffee_inventory_items(${INVENTORY_COLUMNS.join(',')})
          values(${INVENTORY_COLUMNS.map(() => '?').join(',')})`);
        db.exec('begin immediate;');
        try {
          db.exec('delete from coffee_inventory_items;');
          for (const r of rows) stmt.run(...inventoryValues(r, now));
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: rows.length };
      }
      default:
        throw Errors.badRequest('不支持的数据操作');
    }
  }

  return { db, bootstrap, getReport, reportNames, mutate, listTypes, listRawTypes, close: () => db.close() };
}

module.exports = { createDataStore, REPORT_NAMES, SCHEMA };
