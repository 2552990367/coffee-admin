'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { Errors } = require('./errors');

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
  quantity real not null, unit_price real, amount real, receiver text, note text,
  created_at text, updated_at text
);
create index if not exists idx_stock_movements_moved_on on coffee_stock_movements(moved_on);
create table if not exists report_documents(
  name text primary key, payload text not null, updated_at text not null
);
create table if not exists app_users(
  id text primary key, username text unique not null, password_hash text not null,
  display_name text, created_at text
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

  const stockFromDb = x => ({
    id: x.id, date: x.moved_on, direction: x.direction,
    code: x.product_code || '', name: x.product_name, spec: x.specification || '',
    unit: x.unit || '', quantity: num(x.quantity), unitPrice: num(x.unit_price),
    amount: num(x.amount), receiver: x.receiver || '', note: x.note || '',
  });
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
    const stockMovements = db.prepare('select * from coffee_stock_movements order by moved_on desc, created_at desc').all().map(stockFromDb);
    const types = listTypes();
    const rawTypes = listRawTypes();
    const audit = db.prepare('select imported_at,origin,exported_at,counts_json from import_audit order by id desc limit 1').get();
    return {
      mode: 'real',
      Expenses: expenses,
      Materials: materials,
      Products: products,
      Sales: sales,
      StockMovements: stockMovements,
      Types: types,
      rawTypes,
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

  function mutate(op, payload) {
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
        const rows = requireRecords(records, 2000).map(stockToDb);
        const stmt = db.prepare(`insert into coffee_stock_movements(
          id,moved_on,direction,product_code,product_name,specification,unit,quantity,unit_price,amount,receiver,note,created_at,updated_at
        ) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)
        on conflict(id) do update set moved_on=excluded.moved_on,direction=excluded.direction,
          product_code=excluded.product_code,product_name=excluded.product_name,
          specification=excluded.specification,unit=excluded.unit,quantity=excluded.quantity,
          unit_price=excluded.unit_price,amount=excluded.amount,receiver=excluded.receiver,
          note=excluded.note,updated_at=excluded.updated_at`);
        db.exec('begin immediate;');
        try {
          for (const r of rows) stmt.run(r.id, r.moved_on, r.direction, r.product_code,
            r.product_name, r.specification, r.unit, r.quantity, r.unit_price, r.amount,
            r.receiver, r.note, now, now);
          db.exec('commit;');
        } catch (e) { db.exec('rollback;'); throw e; }
        return { ok: true, count: rows.length };
      }
      case 'removeStockMovement': {
        db.prepare('delete from coffee_stock_movements where id = ?').run(String(id || ''));
        return { ok: true };
      }
      default:
        throw Errors.badRequest('不支持的数据操作');
    }
  }

  return { db, bootstrap, getReport, reportNames, mutate, listTypes, listRawTypes, close: () => db.close() };
}

module.exports = { createDataStore, REPORT_NAMES };
