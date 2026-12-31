(() => {
  "use strict";
  const $ = (s) => document.querySelector(s),
    esc = (v) =>
      String(v ?? "").replace(
        /[&<>"']/g,
        (c) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[c],
      ),
    colors = ["#2082e9", "#f5a623", "#20b486", "#8a68db", "#e75b70"];
  const excludedProducts = new Set(["桌游思维预约", "羊肚菌炖花胶（位）", "全品类饮品7次卡", "临时商品", "美式咖啡7次卡", "腊味炒饭", "精选红酒", "古法清远白切鸡", "充值送：日出陶瓷马克杯280ml"]),
    confirmedProductPrefixes = ["芝士帕斯雀牛肉三明治", "芝士可颂三明治", "芝士火腿三明治", "芝士肠仔包", "培根芝士三明治", "油柑美式", "椰青美式", "燕麦拿铁", "香蕉麦片沙拉杯", "香蕉可可希腊酸奶麦片杯", "香草拿铁", "威士忌冷萃", "蒜香法包", "手打芭乐柠檬茶", "生椰拿铁", "热压三明治套餐", "普洱熟茶", "帕斯雀牛肉玉米麦片沙拉杯", "柠檬美式", "茉莉油柑美式", "茉莉奶绿", "抹茶鲜牛乳", "玫珑生椰拿铁", "凤梨酥燕麦拿铁", "焦糖拿铁", "日出双拼", "橙C美式", "拿铁咖啡", "美式咖啡"],
    productAliases = new Map([
      ["茉莉青提气泡爽", "茉莉青提气泡"],
      ["茉莉柠檬气泡", "茉莉柠檬气泡爽"],
      ["抹茶牛乳", "抹茶鲜牛乳"],
      ["莓果酸奶奶昔", "莓果能量奶昔"],
      ["可可鲜牛乳", "可可牛乳"],
    ]);
  const decisionKey = "maidaguo_coffee_sales_name_matches_v1",
    picked = { month: new Set(), unit: new Set() },
    filterValues = { month: [], unit: [] };
  let raw = [],
    decisions = new Map(),
    cleaned = [],
    page = 1,
    pageSize = 20,
    sortKey = "qty",
    sortDir = -1,
    monthlyChart,
    unitChart;
  function toast(t) {
    $("#toast").textContent = t;
    $("#toast").classList.add("show");
    setTimeout(() => $("#toast").classList.remove("show"), 2200);
  }
  function norm(s) {
    return String(s || "")
      .normalize("NFKC")
      .replace(/[‘’“”'"`·•]/g, "")
      .replace(/\s+/g, "")
      .toLowerCase();
  }
  function similarity(a, b) {
    a = norm(a);
    b = norm(b);
    if (a === b) return 1;
    const prev = Array(b.length + 1)
      .fill(0)
      .map((_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let diagonal = prev[0];
      prev[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const old = prev[j];
        prev[j] = Math.min(
          prev[j] + 1,
          prev[j - 1] + 1,
          diagonal + (a[i - 1] === b[j - 1] ? 0 : 1),
        );
        diagonal = old;
      }
    }
    return 1 - prev[b.length] / Math.max(a.length, b.length);
  }
  function pairId(a, b) {
    return [norm(a), norm(b)].sort().join("::");
  }
  function confirmedProductName(name) {
    const value = String(name || "").trim();
    if (value.includes("加浓") && value.includes("醒神美式咖啡")) return "美式咖啡";
    if (value.includes("日出双拼")) return "日出双拼";
    if (value.includes("热压三明治")) return "热压三明治套餐";
    if (value.includes("可颂三明治套餐")) return "可颂三明治套餐";
    if (value.includes("现烤面包套餐")) return "现烤面包套餐";
    const confirmed = confirmedProductPrefixes.find(
      (prefix) =>
        value === prefix ||
        (value.startsWith(prefix) && /^[-[（(]/.test(value.slice(prefix.length))),
    );
    const specificationStart = value.search(/[-[（(]/);
    const baseName = confirmed || (specificationStart > 0
      ? value.slice(0, specificationStart).trim()
      : value);
    return productAliases.get(baseName) || baseName;
  }
  const xml = (text) => new DOMParser().parseFromString(text, "application/xml"),
    columnIndex = (ref) => [...(String(ref).match(/[A-Z]+/i) || ["A"])[0].toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
  function numberOf(value) {
    const n = Number(String(value ?? "").replace(/[,￥¥\s]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  function monthOf(value) {
    const text = String(value ?? "").trim();
    if (/^\d{4}[-/]\d{1,2}/.test(text)) {
      const m = text.match(/^(\d{4})[-/](\d{1,2})/);
      return `${m[1]}-${m[2].padStart(2, "0")}`;
    }
    if (/^\d+(\.\d+)?$/.test(text) && Number(text) > 10000)
      return new Date(Date.UTC(1899, 11, 30) + Number(text) * 86400000).toISOString().slice(0, 7);
    return "";
  }
  async function spreadsheetRows(file) {
    if (/\.csv$/i.test(file.name)) {
      const text = await file.text(), rows = [];
      let row = [], cell = "", quoted = false;
      for (let i = 0; i <= text.length; i++) {
        const c = text[i] || "\n", next = text[i + 1];
        if (c === '"' && quoted && next === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = !quoted;
        else if (c === "," && !quoted) { row.push(cell); cell = ""; }
        else if ((c === "\n" || c === "\r") && !quoted) {
          if (c === "\r" && next === "\n") i++;
          row.push(cell); if (row.some((x) => String(x).trim())) rows.push(row); row = []; cell = "";
        } else cell += c;
      }
      return rows;
    }
    const zip = await JSZip.loadAsync(await file.arrayBuffer()),
      workbook = xml(await zip.file("xl/workbook.xml").async("text")),
      rels = xml(await zip.file("xl/_rels/workbook.xml.rels").async("text")),
      sharedFile = zip.file("xl/sharedStrings.xml"),
      shared = sharedFile ? [...xml(await sharedFile.async("text")).getElementsByTagName("si")].map((n) => [...n.getElementsByTagName("t")].map((t) => t.textContent || "").join("")) : [],
      links = new Map([...rels.getElementsByTagName("Relationship")].map((x) => [x.getAttribute("Id"), x.getAttribute("Target")]));
    for (const sheet of workbook.getElementsByTagName("sheet")) {
      const rid = sheet.getAttribute("r:id") || sheet.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      let target = (links.get(rid) || "").replace(/^\//, "");
      if (!target.startsWith("xl/")) target = "xl/" + target.replace(/^\.\.\//, "");
      const entry = zip.file(target); if (!entry) continue;
      const rows = [...xml(await entry.async("text")).getElementsByTagName("row")].map((r) => {
        const out = [];
        for (const cell of r.getElementsByTagName("c")) {
          const i = columnIndex(cell.getAttribute("r") || "A"), type = cell.getAttribute("t"), rawValue = cell.getElementsByTagName("v")[0]?.textContent ?? "";
          out[i] = type === "s" ? shared[Number(rawValue)] || "" : type === "inlineStr" ? [...cell.getElementsByTagName("t")].map((t) => t.textContent || "").join("") : rawValue;
        }
        return out;
      });
      if (rows.some((r) => r.some((v) => /商品名称/.test(String(v))))) return rows;
    }
    return [];
  }
  async function parseSalesFile(file) {
    const rows = await spreadsheetRows(file), headerIndex = rows.findIndex((r) => r.some((v) => /商品名称/.test(String(v))));
    if (headerIndex < 0) throw new Error("未找到“商品名称”表头");
    const headers = rows[headerIndex].map((x) => String(x || "").trim()), find = (...names) => headers.findIndex((h) => names.some((n) => h === n || h.includes(n))),
      indexes = { month: find("月份", "支付时间", "下单时间", "日期"), name: find("商品名称"), spec: find("商品规格", "规格"), store: find("门店", "销售单位", "店铺"), category: find("商品分组", "商品分类", "分组"), qty: find("销售数量", "销量", "商品数量"), amount: find("销售金额", "成交金额"), returnQty: find("退货数量", "退款数量"), refund: find("退款金额"), netQty: find("净销售数量", "净销量"), netAmount: find("净销售金额", "净销售额") };
    if (indexes.month < 0 || indexes.name < 0 || indexes.store < 0) throw new Error("报表至少需要月份、商品名称和门店字段");
    return rows.slice(headerIndex + 1).map((r) => {
      const salesQuantity = numberOf(r[indexes.qty]), salesAmount = numberOf(r[indexes.amount]), returnQuantity = indexes.returnQty >= 0 ? numberOf(r[indexes.returnQty]) : 0, refundAmount = indexes.refund >= 0 ? numberOf(r[indexes.refund]) : 0;
      return { month: monthOf(r[indexes.month]), productName: String(r[indexes.name] || "").trim(), spec: indexes.spec >= 0 ? String(r[indexes.spec] || "").trim() : "", salesUnit: String(r[indexes.store] || "").trim(), category: indexes.category >= 0 ? String(r[indexes.category] || "").trim() : "", salesQuantity, salesAmount, returnQuantity, refundAmount, netSalesQuantity: indexes.netQty >= 0 ? numberOf(r[indexes.netQty]) : salesQuantity - returnQuantity, netSalesAmount: indexes.netAmount >= 0 ? numberOf(r[indexes.netAmount]) : salesAmount - refundAmount };
    }).filter((x) => x.month && x.productName && x.salesUnit && !excludedProducts.has(x.productName));
  }
  function buildClean() {
    const source = raw.filter((x) => !excludedProducts.has(String(x.productName || "").trim())).map((x) => ({ ...x, originalName: x.productName, productName: confirmedProductName(x.productName) })),
      buckets = new Map(), pending = [], map = new Map();
    source.forEach((x) => {
      const key = [x.month, x.salesUnit].join("\u0001");
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(x);
    });
    buckets.forEach((rows) => {
      const names = [...new Set(rows.map((x) => x.productName))], parent = new Map(names.map((x) => [x, x]));
      const find = (x) => parent.get(x) === x ? x : (parent.set(x, find(parent.get(x))), parent.get(x)),
        union = (a, b) => { a = find(a); b = find(b); if (a !== b) parent.set(b, a); };
      for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
        const a = names[i], b = names[j], score = similarity(a, b), decision = decisions.get(pairId(a, b));
        if (decision === "merge" || (!decision && score >= 0.95)) union(a, b);
        else if (!decision && score >= 0.94) pending.push({ a, b, score, month: rows[0].month, salesUnit: rows[0].salesUnit });
      }
      const groups = new Map(), canonical = new Map();
      names.forEach((name) => { const root = find(name); if (!groups.has(root)) groups.set(root, []); groups.get(root).push(name); });
      groups.forEach((group) => { const chosen = [...group].sort((a, b) => a.length - b.length || a.localeCompare(b, "zh-CN"))[0]; group.forEach((name) => canonical.set(name, chosen)); });
      rows.forEach((r) => {
        const name = canonical.get(r.productName) || r.productName,
        key = [name, r.month, r.salesUnit].join("\u0001"),
        x = map.get(key) || {
          productName: name,
          month: r.month,
          salesUnit: r.salesUnit,
          category: r.category || "",
          salesQuantity: 0,
          returnQuantity: 0,
          refundAmount: 0,
          netSalesQuantity: 0,
          salesAmount: 0,
          netSalesAmount: 0,
          names: new Set(),
        };
      x.salesQuantity += r.salesQuantity;
      x.returnQuantity += r.returnQuantity || 0;
      x.refundAmount += r.refundAmount || 0;
      x.netSalesQuantity += r.netSalesQuantity;
      x.salesAmount += r.salesAmount;
      x.netSalesAmount += r.netSalesAmount;
      x.names.add(r.originalName || r.productName);
      map.set(key, x);
      });
    });
    cleaned = [...map.values()];
    renderReview(pending);
    render();
    return cleaned;
  }
  function buildMulti(key, values, label) {
    filterValues[key] = values;
    const root = $(key === "month" ? "#monthFilter" : "#unitFilter"),
      menu = root.querySelector(".sales-multi-menu"),
      set = picked[key];
    menu.innerHTML =
      `<label><input type="checkbox" data-all ${set.size ? "" : "checked"}>全部${label}</label>` +
      values
        .map(
          (v) =>
            `<label><input type="checkbox" value="${esc(v)}" ${set.has(v) ? "checked" : ""}>${esc(v)}</label>`,
        )
        .join("");
    menu.querySelector("[data-all]").onchange = (e) => {
      if (e.target.checked) set.clear();
      buildMulti(key, values, label);
      page = 1;
      render();
    };
    menu.querySelectorAll("input[value]").forEach(
      (i) =>
        (i.onchange = () => {
          i.checked ? set.add(i.value) : set.delete(i.value);
          buildMulti(key, values, label);
          page = 1;
          render();
        }),
    );
    const a = [...set];
    root.querySelector(".sales-multi-trigger").textContent = !a.length
      ? `全部${label}`
      : a.length === 1
        ? a[0]
        : `已选 ${a.length} 项`;
  }
  function filtered() {
    const q = $("#keyword").value.trim().toLowerCase();
    return cleaned.filter(
      (x) =>
        (!picked.month.size || picked.month.has(x.month)) &&
        (!picked.unit.size || picked.unit.has(x.salesUnit)) &&
        (!q || x.productName.toLowerCase().includes(q)),
    );
  }
  function chartDefaults() {
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { labels: { usePointStyle: true } },
        tooltip: {
          backgroundColor: "#fff",
          titleColor: "#202833",
          bodyColor: "#202833",
          borderColor: "#dfe5ec",
          borderWidth: 1,
          padding: 11,
          boxPadding: 5,
        },
      },
      scales: {
        y: { beginAtZero: true, grid: { color: "#edf1f5" } },
        x: { grid: { display: false } },
      },
    };
  }
  function render() {
    const data = filtered(),
      metric = "salesQuantity",
      months = [...new Set(data.map((x) => x.month))].sort(),
      units = [...new Set(data.map((x) => x.salesUnit))];
    $("#totalQty").textContent = data
      .reduce((n, x) => n + x[metric], 0)
      .toLocaleString();
    $("#cleanCount").textContent = new Set(data.map((x) => x.productName)).size;
    $("#rawCount").textContent = new Set(raw.map((x) => x.productName)).size;
    $("#unitCount").textContent = units.length;
    monthlyChart?.destroy();
    monthlyChart = new Chart($("#monthlyChart"), {
      type: "line",
      data: {
        labels: months,
        datasets: units.map((u, i) => ({
          label: u,
          data: months.map((m) =>
            data
              .filter((x) => x.month === m && x.salesUnit === u)
              .reduce((n, x) => n + x[metric], 0),
          ),
          borderColor: colors[i % colors.length],
          backgroundColor: colors[i % colors.length],
          tension: 0.3,
          pointRadius: 4,
        })),
      },
      options: chartDefaults(),
    });
    unitChart?.destroy();
    unitChart = new Chart($("#unitChart"), {
      type: "doughnut",
      data: {
        labels: units,
        datasets: [
          {
            data: units.map((u) =>
              data
                .filter((x) => x.salesUnit === u)
                .reduce((n, x) => n + x[metric], 0),
            ),
            backgroundColor: colors,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: chartDefaults().plugins,
        cutout: "62%",
      },
    });
    const grouped = [
        ...data
          .reduce((m, x) => {
            const k = x.productName,
              v = m.get(k) || {
                name: k,
                qty: 0,
                amount: 0,
                names: new Set(),
                months: new Set(),
                units: new Set(),
              };
            v.qty += x[metric];
            v.amount += x.salesAmount;
            v.names = new Set([...v.names, ...x.names]);
            v.months.add(x.month);
            v.units.add(x.salesUnit);
            m.set(k, v);
            return m;
          }, new Map())
          .values(),
      ],
      size = pageSize,
      pages = Math.max(1, Math.ceil(grouped.length / size));
    grouped.sort(
      (a, b) =>
        (sortKey === "name"
          ? String(a.name).localeCompare(String(b.name), "zh-CN")
          : Number(a[sortKey]) - Number(b[sortKey])) * sortDir,
    );
    page = Math.min(page, pages);
    $("#salesRows").innerHTML =
      grouped
        .slice((page - 1) * size, page * size)
        .map(
          (x) =>
            `<tr><td>${esc(x.name)}</td><td>${[...x.months].sort().join("、")}</td><td>${[...x.units].join("、")}</td><td><strong>${x.qty.toLocaleString()}</strong></td><td>¥${x.amount.toLocaleString("zh-CN", { minimumFractionDigits: 2 })}</td><td>${x.names.size}</td></tr>`,
        )
        .join("") || '<tr><td colspan="6">暂无数据</td></tr>';
    document.querySelectorAll(".sort-head").forEach((button) => {
      const active = button.dataset.sort === sortKey;
      button.classList.toggle("active", active);
      button.textContent = `${button.dataset.label}${active ? (sortDir === 1 ? " ↑" : " ↓") : ""}`;
    });
    $("#tableCaption").textContent = `共 ${grouped.length} 个商品`;
    $("#pageInfo").textContent = `第 ${page}/${pages} 页`;
    $("#prevPage").disabled = page <= 1;
    $("#nextPage").disabled = page >= pages;
  }
  function renderReview(items) {
    $("#reviewCount").textContent = items.length;
    $("#reviewRows").innerHTML =
      items
        .slice(0, 150)
        .map(
          (x) =>
            `<article class="review-item"><span class="similarity">相似度 ${(x.score * 100).toFixed(1)}%</span><div class="review-names"><div>${esc(x.a)}</div><div>${esc(x.b)}</div></div><button class="btn primary" data-decision="merge" data-a="${esc(x.a)}" data-b="${esc(x.b)}" data-score="${x.score}">合并</button> <button class="btn" data-decision="separate" data-a="${esc(x.a)}" data-b="${esc(x.b)}" data-score="${x.score}">保持分开</button></article>`,
        )
        .join("") || "<p>没有待确认的相似商品。</p>";
    $("#reviewRows")
      .querySelectorAll("[data-decision]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            const id = pairId(b.dataset.a, b.dataset.b);
            decisions.set(id, b.dataset.decision);
            try {
              localStorage.setItem(
                decisionKey,
                JSON.stringify(Object.fromEntries(decisions)),
              );
            } catch {}
            buildClean();
            toast("确认结果已保存到本浏览器");
          }),
      );
  }
  function stableId(value) {
    let hash = 2166136261;
    for (const c of value) { hash ^= c.codePointAt(0); hash = Math.imul(hash, 16777619); }
    return `sale-clean-${(hash >>> 0).toString(16)}`;
  }
  function databaseRecords() {
    return cleaned.map((x) => ({ id: stableId([x.month, x.salesUnit, x.productName].join("|")), sales_month: x.month, product_name: x.productName, specification: "", store_name: x.salesUnit, category: x.category || "", sales_quantity: Number(x.salesQuantity || 0), sales_amount: Number(x.salesAmount || 0), return_quantity: Number(x.returnQuantity || 0), refund_amount: Number(x.refundAmount || 0), net_sales_quantity: Number(x.netSalesQuantity || 0), net_sales_amount: Number(x.netSalesAmount || 0) }));
  }
  async function importSales(file) {
    const loading = $("#loading"), loadingText = loading.querySelector("span");
    loadingText.textContent = "正在解析并清洗销售报表…";
    loading.classList.add("show");
    try {
      const imported = await parseSalesFile(file);
      if (!imported.length) throw new Error("没有读取到有效销售记录");
      raw = imported;
      const originalCount = raw.length;
      buildClean();
      const records = databaseRecords();
      loadingText.textContent = `正在将 ${records.length} 条清洗结果写入数据库…`;
      await window.CoffeeDB.replaceSales(records);
      raw = records.map((x) => ({ id: x.id, month: x.sales_month, productName: x.product_name, spec: x.specification, salesUnit: x.store_name, category: x.category, salesQuantity: x.sales_quantity, salesAmount: x.sales_amount, returnQuantity: x.return_quantity, refundAmount: x.refund_amount, netSalesQuantity: x.net_sales_quantity, netSalesAmount: x.net_sales_amount }));
      picked.month.clear(); picked.unit.clear(); page = 1;
      buildMulti("month", [...new Set(raw.map((x) => x.month))].sort(), "月份");
      buildMulti("unit", [...new Set(raw.map((x) => x.salesUnit))], "门店");
      buildClean();
      toast(`导入成功：${originalCount} 条原始记录清洗为 ${records.length} 条并已保存`);
    } finally {
      loading.classList.remove("show");
      loadingText.textContent = "正在读取销量数据…";
    }
  }
  async function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(decisionKey) || "{}");
      decisions = new Map(Object.entries(saved));
      let records;
      try {
        records = await window.CoffeeDB.listSales();
      } catch (databaseError) {
        const seed = await fetch("data/sample-sales.json").then((r) => r.json());
        records = seed.records;
        console.warn("Supabase 销量数据读取失败，已使用本地缓存", databaseError);
      }
      raw = records.filter((x) => !excludedProducts.has(x.productName));
      buildMulti("month", [...new Set(raw.map((x) => x.month))].sort(), "月份");
      buildMulti("unit", [...new Set(raw.map((x) => x.salesUnit))], "门店");
      buildClean();
    } catch (e) {
      toast("销量数据读取失败：" + e.message);
    } finally {
      $("#loading").classList.remove("show");
    }
  }
  document.querySelectorAll(".sales-multi").forEach(
    (root) =>
      (root.querySelector(".sales-multi-trigger").onclick = (e) => {
        e.stopPropagation();
        document
          .querySelectorAll(".sales-multi.open")
          .forEach((x) => x !== root && x.classList.remove("open"));
        root.classList.toggle("open");
      }),
  );
  document.addEventListener("click", (e) => {
    if (!e.target.closest(".sales-multi"))
      document
        .querySelectorAll(".sales-multi.open")
        .forEach((x) => x.classList.remove("open"));
  });
  $("#keyword").oninput = () => {
    page = 1;
    render();
  };
  $("#resetFilter").onclick = () => {
    picked.month.clear();
    picked.unit.clear();
    buildMulti("month", filterValues.month, "月份");
    buildMulti("unit", filterValues.unit, "门店");
    $("#keyword").value = "";
    page = 1;
    render();
  };
  document.querySelectorAll(".sort-head").forEach((button) => {
    button.onclick = () => {
      const nextKey = button.dataset.sort;
      if (sortKey === nextKey) sortDir *= -1;
      else {
        sortKey = nextKey;
        sortDir = nextKey === "name" ? 1 : -1;
      }
      page = 1;
      render();
    };
  });
  $("#pageSize").onchange = () => {
    pageSize = Number($("#pageSize").value) || 20;
    page = 1;
    render();
  };
  $("#prevPage").onclick = () => {
    page--;
    render();
  };
  $("#nextPage").onclick = () => {
    page++;
    render();
  };
  $("#reviewButton").onclick = () => $("#reviewDrawer").classList.add("show");
  $("#closeReview").onclick = () => $("#reviewDrawer").classList.remove("show");
  $("#reviewDrawer").onclick = (e) => {
    if (e.target === $("#reviewDrawer"))
      $("#reviewDrawer").classList.remove("show");
  };
  document.querySelectorAll("[data-pending]").forEach(
    (x) =>
      (x.onclick = (e) => {
        e.preventDefault();
        toast("该功能正在建设中");
      }),
  );
  $("#salesFile").onchange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try { await importSales(file); }
    catch (error) { console.error(error); toast("导入失败：" + error.message); }
    finally { event.target.value = ""; }
  };
  load();
})();
