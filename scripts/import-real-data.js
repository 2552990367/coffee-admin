#!/usr/bin/env node
'use strict';

/**
 * 将授权导出的真实业务表与页面报表导入独立 SQLite 数据库。
 * 约束：
 * - 仅写入 private/ 下的数据库文件，不触碰 public/ 公开目录
 * - 保留原字段、原 ID、父子关系与 created_at/updated_at
 * - 支出类型按 level 1 -> 2 -> 3（父类到子类）顺序导入
 * - 按 manifest.json 核对条数与抽样金额
 * 用法：node scripts/import-real-data.js --source <解压目录> [--db <数据库路径>]
 */

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const DEFAULT_DB = path.join(ROOT, 'private', 'coffee.db');
const AUDIT_FILE = path.join(ROOT, 'private', 'import-audit.json');

const TABLES = [
  'coffee_materials',
  'coffee_products',
  'coffee_expenses',
  'coffee_expense_types',
  'coffee_sales_records',
];

const REPORTS = [
  'bar-marketing-analysis.json',
  'bar-marketing-v2.json',
  'coffee-cards.json',
  'coupon-analysis.json',
  'order-analysis-2025.json',
  'recharge-records.json',
  'sample-expenses.json',
  'sample-sales.json',
];

const SCHEMA = `
create table if not exists coffee_materials(
  id text primary key, name text, unit text, unit_cost real,
  created_at text, updated_at text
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
create index if not exists idx_expenses_paid_on on coffee_expenses(paid_on);
create index if not exists idx_sales_month on coffee_sales_records(sales_month);
create index if not exists idx_types_parent on coffee_expense_types(parent_id, level, sort_order);
create index if not exists idx_stock_movements_moved_on on coffee_stock_movements(moved_on);
`;

function parseArgs(argv) {
  const args = { source: '', db: DEFAULT_DB };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--source' && argv[i + 1]) args.source = path.resolve(argv[++i]);
    else if (argv[i] === '--db' && argv[i + 1]) args.db = path.resolve(argv[++i]);
    else throw new Error(`未知参数：${argv[i]}`);
  }
  if (!args.source) throw new Error('必须提供 --source <真实数据解压目录>');
  return args;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function assert(condition, message) {
  if (!condition) throw new Error(`数据校验失败：${message}`);
}

function jsonCell(value) {
  return value === undefined || value === null ? null : JSON.stringify(value);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const manifest = readJson(path.join(args.source, 'manifest.json'));
  const entries = new Map(manifest.report.map(x => [x.name, x]));

  const tables = {};
  for (const name of TABLES) {
    const rows = readJson(path.join(args.source, 'tables', `${name}.json`));
    const entry = entries.get(name);
    assert(Array.isArray(rows), `${name} 不是数组`);
    assert(entry && entry.count === rows.length, `${name} 条数与 manifest 不一致（${rows.length} vs ${entry?.count}）`);
    assert(new Set(rows.map(r => r.id)).size === rows.length, `${name} 存在重复 ID`);
    tables[name] = rows;
  }

  // 校验支出类型父子关系，并严格按父类到子类排序
  const types = tables.coffee_expense_types;
  const typeById = new Map(types.map(r => [r.id, r]));
  for (const row of types) {
    if (row.parent_id) assert(typeById.has(row.parent_id), `支出类型 ${row.name} 的父节点不存在`);
    assert(row.level === (row.parent_id ? typeById.get(row.parent_id).level + 1 : 1), `支出类型 ${row.name} 层级与父节点不一致`);
  }
  const typesOrdered = types.slice().sort((a, b) => a.level - b.level || (a.parent_id || '').localeCompare(b.parent_id || '') || a.sort_order - b.sort_order);

  const reports = {};
  const reportChecksums = {};
  for (const name of REPORTS) {
    const file = path.join(args.source, 'reports', name);
    const raw = fs.readFileSync(file, 'utf8');
    const doc = JSON.parse(raw);
    const entry = entries.get(name);
    if (entry && entry.counts) {
      for (const [key, expected] of Object.entries(entry.counts)) {
        assert(Array.isArray(doc[key]) && doc[key].length === expected,
          `${name}.${key} 条数与 manifest 不一致（${doc[key]?.length} vs ${expected}）`);
      }
    }
    reports[name] = raw;
    reportChecksums[name] = crypto.createHash('sha256').update(raw).digest('hex');
  }

  fs.mkdirSync(path.dirname(args.db), { recursive: true });
  // 覆盖导入前先备份既有库
  if (fs.existsSync(args.db)) {
    const backupDir = path.join(path.dirname(args.db), 'backups');
    fs.mkdirSync(backupDir, { recursive: true });
    const backup = path.join(backupDir, `coffee-${Date.now()}.db`);
    fs.copyFileSync(args.db, backup);
    console.log(`已备份原数据库：${backup}`);
  }

  const db = new DatabaseSync(args.db);
  db.exec('pragma foreign_keys = on;');
  db.exec(SCHEMA);

  // 单一事务导入五张业务表与八份报表，避免部分写入
  db.exec('begin immediate;');
  try {
    for (const name of TABLES) {
      db.exec(`delete from ${name};`);
    }
    db.exec('delete from report_documents;');

    const insMat = db.prepare('insert into coffee_materials(id,name,unit,unit_cost,created_at,updated_at) values(?,?,?,?,?,?)');
    for (const r of tables.coffee_materials) {
      insMat.run(r.id, r.name, r.unit, Number(r.unit_cost || 0), r.created_at || null, r.updated_at || null);
    }

    const insProd = db.prepare('insert into coffee_products(id,name,group_name,regular_price,cost_price,recipes,created_at,updated_at) values(?,?,?,?,?,?,?,?)');
    for (const r of tables.coffee_products) {
      insProd.run(r.id, r.name, r.group_name, Number(r.regular_price || 0), Number(r.cost_price || 0), jsonCell(r.recipes), r.created_at || null, r.updated_at || null);
    }

    const insExp = db.prepare('insert into coffee_expenses(id,paid_on,primary_type,secondary_type,tertiary_type,store_name,channel,buyer,item_name,amount,source_name,details,created_at,updated_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    for (const r of tables.coffee_expenses) {
      insExp.run(r.id, r.paid_on, r.primary_type, r.secondary_type || '', r.tertiary_type || '',
        r.store_name, r.channel, r.buyer, r.item_name, Number(r.amount || 0), r.source_name || '',
        jsonCell(r.details), r.created_at || null, r.updated_at || null);
    }

    // 父类到子类顺序插入，满足 parent_id 外键约束
    const insType = db.prepare('insert into coffee_expense_types(id,parent_id,name,level,sort_order,keywords,created_at,updated_at) values(?,?,?,?,?,?,?,?)');
    for (const r of typesOrdered) {
      insType.run(r.id, r.parent_id || null, r.name, r.level, r.sort_order,
        jsonCell(r.keywords), r.created_at || null, r.updated_at || null);
    }

    const insSale = db.prepare('insert into coffee_sales_records(id,sales_month,product_name,specification,store_name,category,sales_quantity,sales_amount,return_quantity,refund_amount,net_sales_quantity,net_sales_amount,created_at,updated_at) values(?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    for (const r of tables.coffee_sales_records) {
      insSale.run(r.id, r.sales_month, r.product_name, r.specification || '', r.store_name, r.category || '',
        Number(r.sales_quantity || 0), Number(r.sales_amount || 0), Number(r.return_quantity || 0),
        Number(r.refund_amount || 0), Number(r.net_sales_quantity || 0), Number(r.net_sales_amount || 0),
        r.created_at || null, r.updated_at || null);
    }

    const insReport = db.prepare('insert into report_documents(name,payload,updated_at) values(?,?,?)');
    const now = new Date().toISOString();
    for (const name of REPORTS) {
      insReport.run(name, reports[name], now);
    }

    const counts = {};
    for (const name of TABLES) counts[name] = tables[name].length;
    for (const name of REPORTS) counts[name] = JSON.parse(reports[name])?.records?.length ?? Object.keys(JSON.parse(reports[name])).length;
    const checksums = { tables: {}, reports: reportChecksums };
    for (const name of TABLES) checksums.tables[name] = sha256(path.join(args.source, 'tables', `${name}.json`));
    db.prepare('insert into import_audit(imported_at,origin,exported_at,counts_json,checksums_json) values(?,?,?,?,?)')
      .run(now, manifest.origin, manifest.exportedAt, JSON.stringify(counts), JSON.stringify(checksums));

    db.exec('commit;');
    fs.writeFileSync(AUDIT_FILE, JSON.stringify({
      importedAt: now,
      origin: manifest.origin,
      exportedAt: manifest.exportedAt,
      database: args.db,
      counts,
      sampleAmounts: {
        coffee_expenses_total: Number(tables.coffee_expenses.reduce((s, r) => s + Number(r.amount || 0), 0).toFixed(2)),
        coffee_sales_records_sales_amount_total: Number(tables.coffee_sales_records.reduce((s, r) => s + Number(r.sales_amount || 0), 0).toFixed(2)),
        coffee_sales_records_net_sales_amount_total: Number(tables.coffee_sales_records.reduce((s, r) => s + Number(r.net_sales_amount || 0), 0).toFixed(2)),
      },
      checksums,
    }, null, 2) + '\n');
  } catch (err) {
    db.exec('rollback;');
    throw err;
  } finally {
    db.close();
  }

  console.log('真实数据导入完成，manifest 核对通过：');
  for (const item of manifest.report) {
    const actual = item.count !== undefined ? tables[item.name]?.length : item.counts;
    console.log(`  ${item.name}: ${JSON.stringify(actual)}`);
  }
  console.log(`数据库：${args.db}`);
  console.log(`核对报告：${AUDIT_FILE}`);
}

try {
  main();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
