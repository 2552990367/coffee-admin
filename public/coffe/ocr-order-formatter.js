(function () {
  'use strict';

  /**
   * 订单/账单截图 OCR 文本结构化 formatter。
   * 严格输出规格：每笔订单一行
   *   日期或时间 : 合并连写版：商品1数量单位¥小计商品2数量单位¥小计... 地址：收货地址 收货人/电话 合计：¥实付总额
   * 多张截图按「===== 图片 N =====」边界分组：连续商品页 + 合计/实付页 = 1 单，结算页结束上一笔。
   */
  const UNITS = '组|盒|袋|份|瓶|罐|包|个|杯|箱|件|斤|公斤|千克|克|毫升|升|条|只|支|提|听|把|块|张|双|套|卷|筒|碗|盘|kg|g|ml|L';
  const KNOWN_UNIT = new RegExp(`^(?:${UNITS})$`, 'i');
  const SETTLE_RE = /(?:实付总额|实际支付|实付款|实付金额|实付|总计金额|总计|合计|支付金额|应付总额|应付)/;
  const HEADER_SKIP = /^(?:商品|品名|名称|数量|单价|金额|小计|序号|规格|单位|优惠|找零|包装费|配送费|运费|商品总额|商品合计|商品金额|订单号|下单时间|订单时间|日期|时间|支付方式|支付|微信支付|支付宝|收货地址|配送地址|地址|收件人|收货人|备注|共\s*\d+件|已选|全选)/;

  const cleanLine = s => String(s || '').replace(/[|｜]/g, ' ').replace(/\s+/g, ' ').trim();
  const keepMoney = raw => String(raw).replace(/[,，]/g, '').replace(/^0+(?=\d)/, '');
  const fmtQty = raw => String(raw).replace(/^0+(?=\d)/, '').replace(/\.0+$/, '');

  function parsePages(rawText) {
    const marker = /^\s*={3,}\s*图片\s*(\d+)\s*={3,}\s*$/;
    const pages = [];
    let current = null;
    for (const raw of String(rawText || '').split(/\r?\n/)) {
      const m = raw.match(marker);
      if (m) {
        current = { index: Number(m[1]), lines: [] };
        pages.push(current);
        continue;
      }
      const line = cleanLine(raw);
      if (!line) continue;
      if (!current) { current = { index: 1, lines: [] }; pages.push(current); }
      current.lines.push(line);
    }
    return pages.filter(p => p.lines.length);
  }

  function extractDate(lines) {
    let explicit = '';
    let clock = '';
    for (const line of lines) {
      const full = line.match(/(20\d{2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/);
      if (full) {
        const mo = +full[2], da = +full[3];
        if (mo >= 1 && mo <= 12 && da >= 1 && da <= 31) {
          explicit = `${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
          break;
        }
      }
      const short = line.match(/(?:^|[\s:：,，])(?:生产日期|下单时间|订单日期|日期)?\s*[:：]?\s*(0?[1-9]|1[0-2])[-/.月](0?[1-9]|[12]\d|3[01])日?(?=$|[\s:：,，])/);
      if (short) {
        explicit = `${String(+short[1]).padStart(2, '0')}-${String(+short[2]).padStart(2, '0')}`;
        break;
      }
    }
    for (let i = 0; i < Math.min(8, lines.length); i += 1) {
      const m = lines[i].match(/(?:^|\s)([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/);
      if (m) { clock = `${m[1].padStart(2, '0')}:${m[2]}`; break; }
    }
    return { explicit, clock };
  }

  function extractAddress(lines) {
    const parts = [];
    for (const line of lines) {
      if (SETTLE_RE.test(line) && !/地址|收货|收件|取件/.test(line)) continue;
      const labeled = line.match(/^(?:收货地址|配送地址|收件地址|取件地址|地址)\s*[：:]?\s*(.+)$/);
      if (labeled) {
        parts.push(labeled[1].trim());
        continue;
      }
      if (/^(?:取件|收件|收货人|收件人)/.test(line)) {
        parts.push(line.trim());
        continue;
      }
      if (/1\d{10}|\*{3,}\d{3,4}|广东省|深圳市|南山区|福田区|街道|大厦|文化中心|体育文化中心/.test(line)
        && /[\u4e00-\u9fa5]{3,}/.test(line) && !/[¥￥]\s*\d/.test(line) && !HEADER_SKIP.test(line)) {
        parts.push(line.trim());
      }
    }
    const joined = parts.join(' ').replace(/\s+/g, ' ').trim();
    return joined === '截图未显示' ? '' : joined;
  }

  function extractTotal(lines) {
    let total = '';
    let settlement = false;
    for (const line of lines) {
      if (/商品总额|商品合计|商品金额|商品小计/.test(line)) continue;
      const m = line.match(/(?:实付总额|实际支付|实付款|实付金额|实付|总计金额|总计|合计|支付金额|应付总额|应付)\s*[：:]?\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)/);
      if (m) { total = keepMoney(m[1]); settlement = true; }
      if (/支付成功|订单完成|交易成功|已支付|提交订单成功/.test(line)) settlement = true;
    }
    return { total, settlement };
  }

  function splitQuantityUnit(nameTail) {
    const m = String(nameTail || '').match(/^(.*?)(\d+(?:\.\d{1,2})?)\s*([A-Za-z\u4e00-\u9fa5]{0,3})\s*$/);
    if (!m) return null;
    let unit = (m[3] || '').trim();
    // 保留规格与数量单位之间的原始空格（如「太古白砂糖1kg 1袋」）
    const name = m[1].replace(/^\s+/, '').replace(/\s+$/, m[3] ? ' ' : '');
    if (!name) return null;
    if (!unit) unit = '份';
    else if (!KNOWN_UNIT.test(unit) && !/^[\u4e00-\u9fa5]{1,2}$/.test(unit)) unit = '份';
    return { name, qty: fmtQty(m[2]), unit };
  }

  function parseItemLine(line) {
    const src = cleanLine(line);
    if (!src || HEADER_SKIP.test(src)) return null;
    if (/^(?:未结算|截图未显示|注[:：]|#)/.test(src)) return null;
    let name = '', qty = '1', unit = '份', sub = '', free = false;

    // 主格式：名称 数量单位¥小计（如「小象3.3g蛋白质鲜牛奶6组¥83.4」「太古白砂糖1kg 1袋¥20.00」）
    let m = src.match(/^(.*?)(\d+(?:\.\d{1,2})?)\s*([A-Za-z\u4e00-\u9fa5]{0,3})\s*[¥￥]\s*(\d+(?:\.\d{1,2})?)\s*$/);
    if (m) {
      const q = splitQuantityUnit(m[1] + m[2] + (m[3] || ''));
      if (q) { name = q.name; qty = q.qty; unit = q.unit; sub = keepMoney(m[4]); }
    }
    // 百度括号格式：名称 数量单位(¥小计) 或 名称(¥小计)
    if (!sub) {
      m = src.match(/^(.*?)[（(]\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*(?:元)?\s*[)）]\s*$/);
      if (m) {
        const q = splitQuantityUnit(m[1]);
        if (q) { name = q.name; qty = q.qty; unit = q.unit; }
        else { name = m[1].trim(); qty = '1'; unit = '份'; }
        sub = keepMoney(m[2]);
      }
    }
    // 名称 ¥小计（无数量）
    if (!sub) {
      m = src.match(/^(.*?)[¥￥]\s*(\d+(?:\.\d{1,2})?)\s*$/);
      if (m) { name = m[1].trim(); sub = keepMoney(m[2]); }
    }
    // 三数：名称 数量 单价 小计
    if (!sub) {
      m = src.match(/^(.*?)\s+(\d+(?:\.\d{1,2})?)\s+(\d+(?:\.\d{1,2})?)\s+(\d+(?:\.\d{1,2})?)\s*$/);
      if (m) {
        name = m[1].trim(); qty = fmtQty(m[2]); unit = '份'; sub = keepMoney(m[4]);
        const t = name.match(/^(.*?)([A-Za-z\u4e00-\u9fa5]{1,2})$/);
        if (t && KNOWN_UNIT.test(t[2])) { name = t[1].trim(); unit = t[2]; }
      }
    }
    // 两数：名称 数量 小计
    if (!sub) {
      m = src.match(/^(.*?)\s+(\d+(?:\.\d{1,2})?)\s+(\d+(?:\.\d{1,2})?)\s*$/);
      if (m) {
        const q = splitQuantityUnit(m[1] + m[2]);
        if (q) { name = q.name; qty = q.qty; unit = q.unit; sub = keepMoney(m[3]); }
      }
    }
    if (!sub || !name || !/[\u4e00-\u9fa5A-Za-z]/.test(name)) return null;
    name = name.replace(/^\d+[.、]\s*/, '').replace(/^[、,，\s]+/, '').replace(/[¥￥]+$/, '');
    if (!name || name.length > 80) return null;
    const amount = Number(sub);
    free = amount === 0 || /赠品|赠送|免费/.test(name);
    if (free && !/[(（]赠品[)）]/.test(name)) name = `${name}(赠品)`;
    return { name, qty, unit, sub: free ? '0' : sub, free };
  }

  function extractVoucher(lines) {
    const joined = lines.join(' ');
    const m = joined.match(/(顺丰速运散单运费|物业管理费|物业费|停车费|快递费|跑腿费|配送费|运费|管理费)[^\n]*?(\d+(?:\.\d{1,2})?)/);
    if (!m) return null;
    return { name: m[1], qty: '', unit: '', sub: keepMoney(m[2]), free: false, voucher: true };
  }

  function parsePage(page) {
    const lines = page.lines;
    const date = extractDate(lines);
    const address = extractAddress(lines);
    const { total, settlement } = extractTotal(lines);
    const items = [];
    for (const line of lines) {
      if (SETTLE_RE.test(line) || /^(?:地址|收货地址|配送地址|收件地址|取件|收件|收货人|收件人)/.test(line)) continue;
      if (HEADER_SKIP.test(line)) continue;
      const item = parseItemLine(line);
      if (item) items.push(item);
    }
    const orderNo = (lines.find(x => /订单号|订单编号/.test(x)) || '').match(/[A-Za-z0-9]{8,}/)?.[0] || '';
    const courier = !items.length && /跑腿|闪送|达达|顺丰同城|帮送/.test(lines.join(' '));
    const voucherItem = !items.length && !courier ? extractVoucher(lines) : null;
    const voucher = Boolean(voucherItem);
    if (voucherItem) items.push(voucherItem);
    const unsettled = !settlement && /购物车|未结算|待支付|确认订单|提交订单/.test(lines.join(' '));
    const truncated = (lines.join(' ').match(/共\s*(\d+)\s*件|共\s*(\d+)\s*种/) || [])[1]
      || (lines.join(' ').match(/共\s*(\d+)\s*件|共\s*(\d+)\s*种/) || [])[2] || '';
    return {
      index: page.index,
      explicitDate: date.explicit,
      clock: date.clock,
      address, total, settlement, items, orderNo,
      courier, voucher, unsettled, truncated,
      standalone: courier || voucher,
    };
  }

  function makeOrder() {
    return {
      items: new Map(), address: '', explicitDate: '', clock: '', total: '',
      settlement: false, courier: false, voucher: false, unsettled: false,
      orderNo: '', truncated: '', notes: [],
    };
  }

  function mergePage(order, info) {
    if (info.explicitDate && (!order.explicitDate || info.index > 1)) order.explicitDate = info.explicitDate;
    if (info.clock && !order.clock) order.clock = info.clock;
    if (info.address && !order.address) order.address = info.address;
    if (info.total && (!order.total || info.settlement)) order.total = info.total;
    if (info.settlement) order.settlement = true;
    if (info.orderNo && !order.orderNo) order.orderNo = info.orderNo;
    if (info.courier) order.courier = true;
    if (info.voucher) order.voucher = true;
    if (info.unsettled) order.unsettled = true;
    if (info.truncated && !order.truncated) order.truncated = info.truncated;
    const authority = info.settlement ? 2 : 1;
    for (const item of info.items) {
      // 赠品与正装视为不同商品，不互相覆盖
      const key = `${item.name.replace(/[\s,，、]/g, '').toLowerCase()}|${item.qty}${item.unit}|${item.sub}`;
      const prev = order.items.get(key);
      if (!prev || authority > prev.authority || (authority === prev.authority && info.index >= prev.index)) {
        order.items.set(key, { ...item, authority, index: info.index });
      }
    }
  }

  function renderOrder(order) {
    const date = order.explicitDate || order.clock || '截图未显示';
    const address = order.address || '截图未显示';
    const goods = [...order.items.values()].map(x => `${x.name}${x.qty}${x.unit}¥${x.sub}`).join('');
    let body = goods;
    if (order.courier && !goods) body = '跑腿订单（无商品明细）';
    const totalText = order.total ? `¥${order.total}` : (order.unsettled ? '截图未显示总计' : '截图未显示');
    const notes = [];
    if (order.unsettled) notes.push('未结算');
    if (order.truncated) notes.push(`注：共${order.truncated}件，截图仅显示部分明细`);
    const suffix = notes.length ? `（${notes.join('；')}）` : '';
    return {
      line: `${date} : 合并连写版：${body} 地址：${address} 合计：${totalText}${suffix}`,
      items: order.items.size,
    };
  }

  function formatOcrOrderText(rawText) {
    const pages = parsePages(rawText);
    if (!pages.length) return { text: '', parsed: 0, items: 0, uncertain: 0 };
    const orders = [];
    let current = null;
    const push = () => { if (current) { orders.push(current); current = null; } };
    for (const page of pages) {
      const info = parsePage(page);
      // 订单号或明确日期变化且当前单已有商品，视为新单
      if (current && ((info.orderNo && current.orderNo && info.orderNo !== current.orderNo)
        || (info.explicitDate && current.explicitDate && info.explicitDate !== current.explicitDate && current.items.size))) {
        push();
      }
      if (!current) current = makeOrder();
      mergePage(current, info);
      // 「合计/总计/实付」页结束上一笔；跑腿/运费等独立凭证也独立成单
      if (info.settlement || info.standalone || info.unsettled) push();
    }
    push();

    const rendered = orders.map(renderOrder);
    return {
      text: rendered.map(x => x.line).join('\n'),
      parsed: orders.length,
      items: rendered.reduce((n, x) => n + x.items, 0),
      uncertain: 0,
    };
  }

  window.formatOcrOrderText = formatOcrOrderText;
})();
