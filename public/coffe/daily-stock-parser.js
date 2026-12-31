/* 每日出入库 · 一句话自然语言解析 */
(function () {
  'use strict';

  const UNITS = ['千克', '毫升', '升', '瓶', '袋', '盒', '份', '个', '杯', '箱', '包', '桶', '罐', '支', '把', '斤', '组', '件', '提', '条', '块', '片', 'kg', 'KG', 'g', 'ml', 'mL', 'L'];
  const SPEC_UNITS = ['千克', '毫升', '升', 'kg', 'KG', 'g', 'ml', 'mL', 'L'];
  const UNIT_RE = UNITS.join('|');
  const SPEC_UNIT_RE = SPEC_UNITS.join('|');

  function pad(n) { return String(n).padStart(2, '0'); }
  function todayStr(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
  function round2(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; }

  function extractDate(text) {
    let m = text.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})\s*日?/);
    if (m) return { date: `${m[1]}-${pad(m[2])}-${pad(m[3])}`, matched: m[0] };
    // 月-日：排除「单价4.9」「¥12.9元」等价格被误判成日期
    const mdRe = /(^|[^\d.])(\d{1,2})\s*([-/月]|\.)\s*(\d{1,2})\s*日?(?![\d.])/g;
    while ((m = mdRe.exec(text))) {
      const sep = m[3], month = +m[2], day = +m[4];
      const start = m.index + m[1].length;
      const before = text.slice(Math.max(0, start - 6), start);
      const after = text.slice(start + m[0].length - m[1].length);
      if (sep === '.' && (m[2].length !== 2 || m[4].length !== 2)) continue;
      if (/[价¥￥@每][^\s]{0,3}$/.test(before)) continue;
      if (/^\s*元/.test(after)) continue;
      if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
        return { date: `${new Date().getFullYear()}-${pad(month)}-${pad(day)}`, matched: m[0].slice(m[1].length).trim() };
      }
    }
    if (/前天/.test(text)) return { date: todayStr(-2), matched: '前天' };
    if (/昨天|昨日/.test(text)) return { date: todayStr(-1), matched: /昨天|昨日/.exec(text)[0] };
    if (/今天|今日|本日/.test(text)) return { date: todayStr(0), matched: /今天|今日|本日/.exec(text)[0] };
    return { date: todayStr(0), matched: '' };
  }

  function extractDirection(text) {
    const inIdx = text.search(/入库|进库|进货|到货|购入|补货|采购进|已收货/);
    const outIdx = text.search(/出库|领用|领料|出货|发出|发出去|卖出|发给|销售出/);
    if (inIdx < 0 && outIdx < 0) return '入库';
    return outIdx >= 0 && (inIdx < 0 || outIdx < inIdx) ? '出库' : '入库';
  }

  function buildCatalog(sources) {
    const map = new Map();
    const add = (name, info) => {
      const key = String(name || '').trim();
      if (!key || map.has(key)) return;
      map.set(key, {
        name: key,
        code: String(info.code || '').trim(),
        spec: String(info.spec || '').trim(),
        unit: String(info.unit || '').trim(),
        unitPrice: Number(info.unitPrice || 0) || 0,
      });
    };
    for (const list of sources || []) {
      for (const row of list || []) {
        add(row.name || row.productName || row.product_name, {
          code: row.code || row.product_code,
          spec: row.spec || row.specification,
          unit: row.unit,
          unitPrice: row.unitPrice ?? row.unit_price ?? row.cost,
        });
      }
    }
    return [...map.values()].sort((a, b) => b.name.length - a.name.length);
  }

  function parseOne(rawText, catalog) {
    let text = String(rawText || '').trim();
    if (!text) return null;
    const used = [];
    const mask = token => {
      if (!token) return;
      used.push(token);
      text = text.replace(token, ' '.repeat(token.length));
    };

    const dateInfo = extractDate(text);
    mask(dateInfo.matched);

    // 收货人/备注提取（先剔除，避免「收货人」干扰方向判断）
    let receiver = '';
    let receiverMatch = text.match(/(?:收货人|收件人|签收人|收货)\s*[:：]?\s*([\u4e00-\u9fa5A-Za-z0-9]{2,10})(?=\s|$|[，,。；;])/);
    if (!receiverMatch) receiverMatch = text.match(/(?:交给|发给)\s*([\u4e00-\u9fa5A-Za-z]{2,6})/);
    if (receiverMatch) { receiver = receiverMatch[1].trim(); mask(receiverMatch[0]); }

    let note = '';
    const noteMatch = text.match(/备注\s*[:：]\s*([^，,。；;\n]+)/);
    if (noteMatch) { note = noteMatch[1].trim(); mask(noteMatch[0]); }

    const direction = extractDirection(text);

    // 明确金额优先于单价
    let amount = NaN;
    const amountMatch = text.match(/(?:金额|合计|总计|总额|实付|共(?:计)?|一共)\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元?/);
    if (amountMatch) { amount = Number(amountMatch[1]); mask(amountMatch[0]); }
    else {
      const yuanTotal = text.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)\s*元?(?=\s|$|[，,。；;])/);
      if (yuanTotal && !/(?:单价|每)/.test(text.slice(Math.max(0, yuanTotal.index - 6), yuanTotal.index))) {
        amount = Number(yuanTotal[1]);
        mask(yuanTotal[0]);
      }
    }

    let unitPrice = NaN;
    const priceMatch = text.match(/(?:单价|进价|售价|价格|每.{0,3}|[@＠])\s*[¥￥]?\s*(\d+(?:\.\d{1,2})?)\s*元?/) ||
      text.match(/[¥￥]\s*(\d+(?:\.\d{1,2})?)\s*元?/) ||
      text.match(/(\d+(?:\.\d{1,2})?)\s*元\s*\/\s*[A-Za-z\u4e00-\u9fa5]{1,3}/) ||
      text.match(/(\d+(?:\.\d{1,2})?)\s*元/);
    if (priceMatch) { unitPrice = Number(priceMatch[1]); mask(priceMatch[0]); }

    // 规格（950ml / 1kg / 500g）
    let spec = '';
    const specMatch = text.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(${SPEC_UNIT_RE})(?![A-Za-z])`, 'i'));
    if (specMatch) {
      spec = `${specMatch[1]}${specMatch[2]}`;
      mask(specMatch[0]);
    }

    // 产品编码
    let code = '';
    const codeMatch = text.match(/(?:编码|货号|编号)\s*[:：]?\s*([A-Za-z0-9_-]{2,12})/) ||
      text.match(/(?:^|\s)([A-Z]{2,6}\d{1,6})(?=\s|$)/);
    if (codeMatch) { code = codeMatch[1].toUpperCase(); mask(codeMatch[0]); }

    // 数量与单位（在剔除已识别片段后匹配）
    let quantity = NaN, unit = '';
    const qtyMatch = text.match(new RegExp(`(?:数量|共|入了?|进了?|出了?|领了?)?\\s*(\\d+(?:\\.\\d{1,2})?)\\s*(${UNIT_RE})?`, 'i'));
    if (qtyMatch) {
      quantity = Number(qtyMatch[1]);
      unit = qtyMatch[2] || '';
      mask(qtyMatch[0]);
    } else {
      const bareQty = text.match(/(\d+(?:\.\d{1,2})?)/);
      if (bareQty) { quantity = Number(bareQty[1]); mask(bareQty[0]); }
    }

    // 从目录匹配产品（优先最长名称匹配，补全编码/规格/单位）
    let name = '', catalogHit = null;
    for (const item of catalog) {
      if (text.includes(item.name)) { catalogHit = item; name = item.name; break; }
    }
    if (!name) {
      const cleaned = text
        .replace(new RegExp(`(?:入库|进库|进货|到货|收货|购入|补货|出库|领用|领料|出货|发出|卖出|发给|销售出|数量|单价|进价|售价|价格|金额|合计|总计|总额|实付|收货人|收件人|签收人|备注)`, 'g'), ' ')
        .replace(new RegExp(`\\d+(?:\\.\\d+)?\\s*(${UNIT_RE})?`, 'gi'), ' ')
        .replace(/[，,。；;:：()（）\[\]【】、¥￥@\s]/g, '')
        .trim();
      name = cleaned.slice(0, 40);
    }
    if (catalogHit) {
      code = code || catalogHit.code;
      spec = spec || catalogHit.spec;
      unit = unit || catalogHit.unit;
      if (!Number.isFinite(unitPrice) && catalogHit.unitPrice) unitPrice = catalogHit.unitPrice;
      // 商品名后面直接跟人名（如「出库牛奶1瓶吕庆庆」）时，识别为收货人
      if (!receiver) {
        const leftover = text
          .replace(catalogHit.name, ' ')
          .replace(new RegExp('(?:' + '入库|进库|进货|到货|购入|补货|出库|领用|领料|出货|发出|卖出|发给|销售出|数量|单价|进价|售价|价格|金额|合计|总计|总额|实付|收货人|收件人|签收人|备注' + ')', 'g'), ' ')
          .replace(new RegExp('\d+(?:\.\d+)?\s*(' + UNIT_RE + ')?', 'gi'), ' ')
          .replace(/[，,。；;:：()（）\[\]【】、¥￥@\s]/g, '')
          .trim();
        if (leftover.length >= 2 && leftover.length <= 4 && /^[\u4e00-\u9fa5]+$/.test(leftover)) receiver = leftover;
      }
    }

    if (!name) return null;
    // 没有说数量的已匹配商品默认按数量 1 处理（确认环节可修改）
    if (!Number.isFinite(quantity) || quantity <= 0) quantity = 1;

    if (!Number.isFinite(amount)) {
      amount = Number.isFinite(unitPrice) ? round2(quantity * unitPrice) : 0;
    } else amount = round2(amount);
    if (Number.isFinite(unitPrice)) unitPrice = round2(unitPrice);
    else unitPrice = quantity ? round2(amount / quantity) : 0;

    return {
      id: 'stock_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
      date: dateInfo.date,
      direction,
      code,
      name,
      spec,
      unit: unit || (catalogHit ? catalogHit.unit : ''),
      quantity,
      unitPrice,
      amount,
      receiver,
      note: note || '一句话录入',
    };
  }

  // 把一句话拆成多条：按换行/分号/句号/逗号拆分；同一段内若出现以「入库/出库」等动词开头的新片段（空格分隔）也拆开
  function splitSegments(input) {
    const raw = String(input || '').replace(/\r/g, '');
    const parts = raw.split(/[\n；;。，,]+/).map(x => x.trim()).filter(Boolean);
    const dirStart = /^(?:(?:今天|今日|昨天|昨日|前天|\d{4}[-/.年]\d{1,2}[-/.月]\d{1,2}[日号]?|\d{1,2}[-/.月]\d{1,2}[日号]?)\s*)*(?:入库|进库|进货|到货|购入|补货|采购进|已收货|出库|领用|领料|出货|发出|卖出|发给|销售出)/;
    const out = [];
    for (const part of parts) {
      const tokens = part.split(/\s+/).filter(Boolean);
      if (tokens.length <= 1) { out.push(part); continue; }
      let buf = tokens[0];
      for (let i = 1; i < tokens.length; i++) {
        if (dirStart.test(tokens[i])) { if (buf.trim()) out.push(buf.trim()); buf = tokens[i]; }
        else buf += ' ' + tokens[i];
      }
      if (buf.trim()) out.push(buf.trim());
    }
    return out;
  }

  function parseStockSentence(input, sources) {
    const catalog = buildCatalog(sources);
    let parts = splitSegments(input);
    // 单独成段的「收货人：张三」作为整批默认收货人
    let globalReceiver = '';
    parts = parts.filter(part => {
      const m = part.match(/^(?:收货人|收件人|签收人)\s*[:：]?\s*([\u4e00-\u9fa5A-Za-z0-9]{2,10})$/);
      if (m) { globalReceiver = m[1]; return false; }
      return true;
    });
    const records = [];
    const failed = [];
    for (const part of parts) {
      const rec = parseOne(part, catalog);
      if (rec) { if (!rec.receiver && globalReceiver) rec.receiver = globalReceiver; records.push(rec); }
      else failed.push(part);
    }
    return { records, failed };
  }

  window.parseStockSentence = parseStockSentence;
  window.__stockCatalog = buildCatalog;
})();
