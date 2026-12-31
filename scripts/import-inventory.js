#!/usr/bin/env node
'use strict';

/**
 * 导入「华侨城最新盘点表（成本统计）单价计算表」到独立 SQLite 数据库的库存表 coffee_inventory_items。
 * 数据来源：private/inventory-import/inventory.json（由原 xlsx 三个工作表：吧台库存 / 厨房库存 / 仓库库存 规范化得到，共 218 条）
 * 特点：
 * - 幂等：按 id（inv_<sheet>_<行号>）upsert，重复执行只更新不重复插入，不影响用户后续新增的记录
 * - 保留原始排序（sort_order）与全部字段
 * - 不触碰 public/ 公开目录
 * 用法：node scripts/import-inventory.js [--file <json路径>] [--db <数据库路径>] [--replace]
 *   --replace 先清空库存表再导入（用于整表重置）
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { SCHEMA } = require('../server/data-store');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_DB = path.join(ROOT, 'private', 'coffee.db');
const DEFAULT_FILE = path.join(ROOT, 'private', 'inventory-import', 'inventory.json');

const args = process.argv.slice(2);
const argOf = name => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
};
const dbPath = path.resolve(argOf('--db') || DEFAULT_DB);
const file = path.resolve(argOf('--file') || DEFAULT_FILE);
const replace = args.includes('--replace');

if (!fs.existsSync(file)) {
  console.error(`库存数据文件不存在：${file}`);
  process.exit(1);
}
const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
if (!Array.isArray(rows) || !rows.length) {
  console.error('库存数据为空或格式不正确');
  process.exit(1);
}

const str = v => (v === null || v === undefined ? '' : String(v));
const optNum = v => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
const toDb = x => ({
  id: String(x.id),
  sort_order: optNum(x.sortOrder),
  zone: str(x.zone) || '吧台库存',
  name: str(x.name) || '未命名',
  material_category: str(x.materialCategory),
  barcode: str(x.barcode),
  spec: str(x.spec),
  min_sale_qty: str(x.minSaleQty),
  unit: str(x.unit),
  quantity: optNum(x.quantity),
  quantity_unit: str(x.quantityUnit),
  purchase_price: optNum(x.purchasePrice),
  sale_price: optNum(x.salePrice),
  stock_value: optNum(x.stockValue),
  wholesale_price: optNum(x.wholesalePrice),
  member_price: str(x.memberPrice),
  member_discount: str(x.memberDiscount),
  points_item: str(x.pointsItem),
  stock_max: optNum(x.stockMax),
  stock_min: optNum(x.stockMin),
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

const COLUMNS = [
  'id', 'sort_order', 'zone', 'name', 'material_category', 'barcode', 'spec', 'min_sale_qty',
  'unit', 'quantity', 'quantity_unit', 'purchase_price', 'sale_price', 'stock_value',
  'wholesale_price', 'member_price', 'member_discount', 'points_item', 'stock_max', 'stock_min',
  'label_print', 'brand', 'supplier', 'production_date', 'shelf_life', 'pinyin_code', 'custom1',
  'custom2', 'is_weighed', 'is_scaled', 'is_counted', 'scale_code', 'product_status',
  'description', 'no_stock', 'created_at', 'updated_at',
];
const UPDATES = COLUMNS.filter(c => c !== 'id' && c !== 'created_at').map(c => `${c}=excluded.${c}`).join(',');

if (!fs.existsSync(dbPath)) {
  console.error(`数据库不存在：${dbPath}`);
  process.exit(1);
}
const db = new DatabaseSync(dbPath);
db.exec('pragma foreign_keys = on;');
db.exec(SCHEMA);

const now = new Date().toISOString();
const stmt = db.prepare(`insert into coffee_inventory_items(${COLUMNS.join(',')})
  values(${COLUMNS.map(() => '?').join(',')})
  on conflict(id) do update set ${UPDATES}`);

db.exec('begin immediate;');
try {
  if (replace) db.exec('delete from coffee_inventory_items;');
  for (const raw of rows) {
    const r = toDb(raw);
    stmt.run(...COLUMNS.map(c => (c === 'created_at' || c === 'updated_at' ? now : r[c])));
  }
  db.exec('commit;');
} catch (e) {
  db.exec('rollback;');
  db.close();
  console.error('导入失败：', e.message);
  process.exit(1);
}

const stat = db.prepare(`select zone, count(*) as c, round(sum(coalesce(stock_value, 0)), 2) as amount
  from coffee_inventory_items group by zone order by zone`).all();
const total = db.prepare('select count(*) as c, round(sum(coalesce(stock_value, 0)), 2) as amount from coffee_inventory_items').get();
console.log(`导入完成：${rows.length} 条 → ${dbPath}`);
for (const s of stat) console.log(`  ${s.zone}: ${s.c} 条，库存金额 ¥${s.amount}`);
console.log(`  合计：${total.c} 条，库存金额 ¥${total.amount}`);
db.close();
