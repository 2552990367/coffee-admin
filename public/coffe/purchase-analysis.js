(() => {
  "use strict";
  const $ = (s) => document.querySelector(s),
    key = "sunrise_expenses_2026_v5",
    money = (n) =>
      "¥" +
      Number(n || 0).toLocaleString("zh-CN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }),
    sum = (a) => a.reduce((n, x) => n + Number(x.amount || 0), 0),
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
      );
  const colors = [
    "#2082e9",
    "#20b486",
    "#f49b36",
    "#8a68db",
    "#e75b70",
    "#28a5b8",
    "#d3ad28",
    "#64748b",
  ];
  let secondaryMap = {},
    tertiaryMap = {};
  const tooltipCard = () => ({
    backgroundColor: "rgba(255,255,255,.98)",
    titleColor: "#64748b",
    bodyColor: "#202833",
    borderColor: "#dfe5ec",
    borderWidth: 1,
    padding: 12,
    cornerRadius: 7,
    displayColors: true,
    boxPadding: 5,
    titleFont: { size: 13, weight: "normal" },
    bodyFont: { size: 13, weight: "600" },
  });
  const picked = {
      store: new Set(),
      type: new Set(),
      secondaryType: new Set(),
      tertiaryType: new Set(),
      buyer: new Set(),
    },
    charts = {};
  const columns = [
    ["date", "支付时间"],
    ["type", "一级支出类型"],
    ["secondaryType", "二级支出类型"],
    ["tertiaryType", "三级支出类型"],
    ["store", "门店"],
    ["channel", "渠道"],
    ["buyer", "采购人"],
    ["item", "购买物品"],
    ["amount", "购买金额"],
  ];
  const visible = new Set(columns.map((x) => x[0])),
    columnFilters = {};
  let all = [],
    shown = [],
    page = 1,
    sortKey = "date",
    sortDir = -1,
    timer,
    drillPath = [];
  const expandedExpenseRows = new Set();
  function toast(t) {
    $("#toast").textContent = t;
    $("#toast").classList.add("show");
    setTimeout(() => $("#toast").classList.remove("show"), 1800);
  }
  function group(a, k) {
    const m = new Map();
    a.forEach((x) => {
      const v = x[k] || "未注明";
      m.set(v, (m.get(v) || 0) + Number(x.amount || 0));
    });
    return [...m].sort((a, b) => b[1] - a[1]);
  }
  function iso(d) {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function parseIso(v) {
    const [y, m, d] = v.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  function monthsBetween(start, end) {
    const out = [],
      d = new Date(start.getFullYear(), start.getMonth(), 1),
      last = new Date(end.getFullYear(), end.getMonth(), 1);
    while (d <= last) {
      out.push(
        `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      );
      d.setMonth(d.getMonth() + 1);
    }
    return out;
  }
  function debounceRender() {
    clearTimeout(timer);
    timer = setTimeout(render, 100);
  }
  function validRange() {
    let s = $("#startDate").value || "2026-01-01",
      e = $("#endDate").value || "2026-12-31";
    if (s > e) [s, e] = [e, s];
    return [s, e];
  }
  function matchesMulti(x) {
    const basic =
        (!picked.store.size || picked.store.has(x.store)) &&
        (!picked.buyer.size || picked.buyer.has(x.buyer)),
      hasType =
        picked.type.size ||
        picked.secondaryType.size ||
        picked.tertiaryType.size,
      typeMatch =
        !hasType ||
        picked.type.has(x.type) ||
        picked.secondaryType.has(x.secondaryType) ||
        picked.tertiaryType.has(x.tertiaryType);
    return basic && typeMatch;
  }
  function subDetails(parent) {
    const details = Array.isArray(parent.details) ? parent.details.filter(Boolean) : [];
    if (details.length !== 1) return details;
    const detail = details[0], text = value => String(value || '').trim();
    const sameItem = !text(detail.item) || text(detail.item) === text(parent.item);
    const sameSecondary = !text(detail.secondaryType) || text(detail.secondaryType) === text(parent.secondaryType);
    const sameTertiary = !text(detail.tertiaryType) || text(detail.tertiaryType) === text(parent.tertiaryType);
    const sameAmount = !Number(detail.amount) || Math.abs(Number(detail.amount) - Number(parent.amount || 0)) < 0.01;
    return sameItem && sameSecondary && sameTertiary && sameAmount ? [] : details;
  }
  function expandedAll() {
    return all.flatMap((parent) =>
      subDetails(parent).length
        ? subDetails(parent).map((detail, i) => ({
            ...parent,
            ...detail,
            id: `${parent.id}::${detail.id || i}`,
            _parentId: parent.id,
            amount: Number(detail.amount || 0),
            item: detail.item || "未注明",
            secondaryType: detail.secondaryType || "",
            tertiaryType: detail.tertiaryType || "",
            details: undefined,
          }))
        : parent,
    );
  }
  function selectRange(start, end) {
    return expandedAll().filter(
      (x) => x.date >= start && x.date <= end && matchesMulti(x),
    );
  }
  function current() {
    const [s, e] = validRange();
    return selectRange(s, e);
  }
  function comparisonRange(mode) {
    const [s, e] = validRange(),
      sd = parseIso(s),
      ed = parseIso(e);
    if (mode === "year") {
      sd.setFullYear(sd.getFullYear() - 1);
      ed.setFullYear(ed.getFullYear() - 1);
    } else {
      const days = Math.round((ed - sd) / 86400000) + 1;
      sd.setDate(sd.getDate() - days);
      ed.setDate(ed.getDate() - days);
    }
    return [iso(sd), iso(ed)];
  }
  function comparisonData(mode) {
    if (mode === "none") return [];
    const [s, e] = comparisonRange(mode);
    return selectRange(s, e);
  }
  function setRange(mode) {
    const latest = all.reduce(
        (m, x) => (x.date > m ? x.date : m),
        "2026-01-01",
      ),
      anchor = parseIso(latest);
    let start = new Date(anchor),
      end = new Date(anchor);
    if (mode === "year") {
      start = new Date(2026, 0, 1);
      end = new Date(2026, 11, 31);
    } else if (mode === "current") {
      start = new Date(2026, anchor.getMonth(), 1);
      end = new Date(2026, anchor.getMonth() + 1, 0);
    } else if (mode === "7days") {
      end = new Date();
      end.setHours(0, 0, 0, 0);
      start = new Date(end);
      start.setDate(end.getDate() - 6);
    } else if (mode === "previous") {
      start = new Date(2026, anchor.getMonth() - 1, 1);
      end = new Date(2026, anchor.getMonth(), 0);
    } else {
      start = new Date(2026, anchor.getMonth() - Number(mode) + 1, 1);
      end = new Date(2026, anchor.getMonth() + 1, 0);
    }
    $("#startDate").value = iso(start);
    $("#endDate").value = iso(end);
    document
      .querySelectorAll("[data-range]")
      .forEach((b) => b.classList.toggle("active", b.dataset.range === mode));
    debounceRender();
  }
  function setQuickMonth(month) {
    if (!month) return;
    const n = Number(month);
    $("#startDate").value = `2026-${month}-01`;
    $("#endDate").value = iso(new Date(2026, n, 0));
    document
      .querySelectorAll("[data-range]")
      .forEach((b) => b.classList.remove("active"));
    debounceRender();
  }
  function secondaryOptions() {
    const parents = picked.type.size
      ? [...picked.type]
      : Object.keys(secondaryMap);
    return [...new Set(parents.flatMap((x) => secondaryMap[x] || []))];
  }
  function tertiaryOptions() {
    const parents = picked.secondaryType.size
      ? [...picked.secondaryType]
      : secondaryOptions();
    return [...new Set(parents.flatMap((x) => tertiaryMap[x] || []))];
  }
  function syncTertiary() {
    const values = tertiaryOptions();
    [...picked.tertiaryType].forEach((x) => {
      if (!values.includes(x)) picked.tertiaryType.delete(x);
    });
    buildMulti("tertiaryType", values);
  }
  function syncSecondary() {
    const values = secondaryOptions();
    [...picked.secondaryType].forEach((x) => {
      if (!values.includes(x)) picked.secondaryType.delete(x);
    });
    buildMulti("secondaryType", values);
    syncTertiary();
  }
  function preferredSort(values, preferred = []) {
    const rank = (value) => {
      const exact = preferred.indexOf(value);
      if (exact >= 0) return exact;
      const fuzzy = preferred.findIndex((name) =>
        String(value).includes(name.replace(/店$/, "")),
      );
      return fuzzy >= 0 ? fuzzy : 999;
    };
    return [...new Set(values.filter(Boolean))].sort(
      (a, b) => rank(a) - rank(b) || a.localeCompare(b, "zh-CN"),
    );
  }
  function buildMulti(k, values) {
    const root = $(`.multi-select[data-key="${k}"]`),
      menu = root.querySelector(".multi-menu"),
      label = { store: "门店", buyer: "采购人" }[k],
      preferred =
        k === "store" ? ["华侨城店", "粤海店"] : ["啊清", "庆庆", "焕维"];
    values = preferredSort(values, preferred);
    menu.innerHTML =
      `<label class="select-all"><input type="checkbox" data-all ${picked[k].size === 0 ? "checked" : ""}>全部${label}</label>` +
      values
        .map(
          (v) =>
            `<label><input type="checkbox" value="${esc(v)}" ${picked[k].has(v) ? "checked" : ""}>${esc(v)}</label>`,
        )
        .join("");
    menu.querySelector("[data-all]").onchange = (e) => {
      if (e.target.checked) picked[k].clear();
      buildMulti(k, values);
      debounceRender();
    };
    menu.querySelectorAll("input[value]").forEach(
      (i) =>
        (i.onchange = () => {
          i.checked ? picked[k].add(i.value) : picked[k].delete(i.value);
          buildMulti(k, values);
          debounceRender();
        }),
    );
    const a = [...picked[k]];
    root.querySelector(".multi-trigger").textContent = !a.length
      ? `全部${label}`
      : a.length === 1
        ? a[0]
        : `已选 ${a.length} 项`;
  }
  function buildTypeTree() {
    const root = $('.multi-select[data-key="type"]'),
      menu = root.querySelector(".multi-menu"),
      selected =
        picked.type.size + picked.secondaryType.size + picked.tertiaryType.size,
      types = Object.keys(secondaryMap),
      oldSearch = menu.querySelector("[data-type-search]")?.value || "";
    menu.innerHTML =
      `<div class="type-tree-search"><input data-type-search placeholder="搜索一、二、三级类型" value="${esc(oldSearch)}"></div><label class="tree-row select-all" data-search-text="全部支出类型"><input type="checkbox" data-type-all ${selected === 0 ? "checked" : ""}>全部支出类型</label>` +
      types
        .map(
          (primary) =>
            `<div class="tree-group" data-search-text="${esc([primary, ...(secondaryMap[primary] || []), ...(secondaryMap[primary] || []).flatMap((x) => tertiaryMap[x] || [])].join(" "))}"><div class="tree-divider"></div><label class="tree-row level-1"><input type="checkbox" data-level="type" value="${esc(primary)}" data-primary="${esc(primary)}" ${picked.type.has(primary) ? "checked" : ""}>${esc(primary)}</label>${(secondaryMap[primary] || []).map((secondary) => `<div class="tree-secondary" data-search-text="${esc([secondary, ...(tertiaryMap[secondary] || [])].join(" "))}"><label class="tree-row level-2"><input type="checkbox" data-level="secondaryType" value="${esc(secondary)}" data-primary="${esc(primary)}" ${picked.secondaryType.has(secondary) ? "checked" : ""}>${esc(secondary)}</label>${(tertiaryMap[secondary] || []).map((tertiary) => `<label class="tree-row level-3" data-search-text="${esc(tertiary)}"><input type="checkbox" data-level="tertiaryType" value="${esc(tertiary)}" data-primary="${esc(primary)}" data-secondary="${esc(secondary)}" ${picked.tertiaryType.has(tertiary) ? "checked" : ""}>${esc(tertiary)}</label>`).join("")}</div>`).join("")}</div>`,
        )
        .join("");
    const search = menu.querySelector("[data-type-search]"),
      filterTree = () => {
        const q = search.value.trim().toLowerCase();
        menu
          .querySelectorAll(".tree-group,.tree-secondary,.tree-row.level-3")
          .forEach(
            (node) =>
              (node.style.display =
                !q || node.dataset.searchText.toLowerCase().includes(q)
                  ? ""
                  : "none"),
          );
      };
    search.oninput = filterTree;
    search.onclick = (e) => e.stopPropagation();
    filterTree();
    menu.querySelector("[data-type-all]").onchange = (e) => {
      if (e.target.checked) {
        picked.type.clear();
        picked.secondaryType.clear();
        picked.tertiaryType.clear();
      }
      buildTypeTree();
      debounceRender();
    };
    menu.querySelectorAll("[data-level]").forEach(
      (input) =>
        (input.onchange = () => {
          const checked = input.checked,
            level = input.dataset.level,
            primary = input.dataset.primary,
            secondary = input.dataset.secondary;
          if (level === "type") {
            checked
              ? picked.type.add(input.value)
              : picked.type.delete(input.value);
            (secondaryMap[input.value] || []).forEach((s) => {
              checked
                ? picked.secondaryType.add(s)
                : picked.secondaryType.delete(s);
              (tertiaryMap[s] || []).forEach((t) =>
                checked
                  ? picked.tertiaryType.add(t)
                  : picked.tertiaryType.delete(t),
              );
            });
          } else if (level === "secondaryType") {
            checked
              ? picked.secondaryType.add(input.value)
              : picked.secondaryType.delete(input.value);
            (tertiaryMap[input.value] || []).forEach((t) =>
              checked
                ? picked.tertiaryType.add(t)
                : picked.tertiaryType.delete(t),
            );
            if (!checked && primary) picked.type.delete(primary);
          } else {
            checked
              ? picked.tertiaryType.add(input.value)
              : picked.tertiaryType.delete(input.value);
            if (!checked) {
              if (primary) picked.type.delete(primary);
              if (secondary) picked.secondaryType.delete(secondary);
            }
          }
          buildTypeTree();
          debounceRender();
        }),
    );
    const count =
        picked.type.size + picked.secondaryType.size + picked.tertiaryType.size,
      labels = [
        ...picked.type,
        ...picked.secondaryType,
        ...picked.tertiaryType,
      ];
    root.querySelector(".multi-trigger").textContent = !count
      ? "全部支出类型"
      : count === 1
        ? labels[0]
        : `已选 ${count} 项`;
  }
  function initFilters() {
    const rows = expandedAll();
    buildMulti(
      "store",
      rows.map((x) => x.store),
    );
    buildTypeTree();
    buildMulti(
      "buyer",
      rows.map((x) => x.buyer),
    );
  }
  function periodCompare(now, old) {
    if (!old) return null;
    return (now - old) / old;
  }
  function kpis() {
    const total = sum(shown),
      mode = $("#comparePeriod").value,
      compareMode = mode === "none" ? "previous" : mode,
      [compareStart, compareEnd] = comparisonRange(compareMode),
      comparison = comparisonData(compareMode),
      old = sum(comparison),
      rate = periodCompare(total, old),
      arrow = rate === null ? "" : rate >= 0 ? "↑" : "↓",
      rangeText = `${compareStart} 至 ${compareEnd}`;
    $("#totalAmount").textContent = money(total);
    $("#totalTrend").textContent =
      rate === null
        ? "上一周期暂无数据"
        : `较上一周期 ${arrow} ${Math.abs(rate * 100).toFixed(1)}%`;
    $("#totalTrend").className = rate > 0 ? "rise" : rate < 0 ? "fall" : "";
    $("#periodRate").textContent =
      rate === null
        ? "--"
        : `${rate >= 0 ? "+" : ""}${(rate * 100).toFixed(1)}%`;
    $("#periodRate").className = rate > 0 ? "rise" : rate < 0 ? "fall" : "";
    $("#periodText").textContent = old
      ? `对比金额 ${money(old)} · ${rangeText}`
      : `暂无可比数据 · ${rangeText}`;
    $("#avgAmount").textContent = money(
      shown.length ? total / shown.length : 0,
    );
    $("#recordCount").textContent = `${shown.length.toLocaleString()} 条记录`;
  }
  function monthlyAverage() {
    const [s, e] = validRange(),
      months = monthsBetween(parseIso(s), parseIso(e)).length,
      total = sum(shown);
    $("#monthlyAvg").textContent = money(months ? total / months : 0);
    $("#monthlyCount").textContent = `按 ${months} 个月计算`;
  }
  function destroy(name) {
    charts[name]?.destroy();
    charts[name] = null;
  }
  function commonOptions() {
    return {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        tooltip: {
          ...tooltipCard(),
          callbacks: { label: (c) => ` ${c.dataset.label}：${money(c.raw)}` },
        },
        legend: { labels: { usePointStyle: true, boxWidth: 8 } },
      },
      scales: {
        x: { grid: { display: false } },
        y: {
          beginAtZero: true,
          grid: { color: "#e9eef5" },
          ticks: { callback: (v) => "¥" + Number(v).toLocaleString() },
        },
      },
    };
  }
  function trend() {
    const [s, e] = validRange(),
      months = monthsBetween(parseIso(s), parseIso(e)),
      single = months.length === 1,
      mode = $("#trendMode").value,
      keys =
        mode === "total"
          ? ["总支出"]
          : [...new Set(shown.map((x) => x[mode] || "未注明"))],
      datasets = keys.map((name, i) => ({
        label: name,
        data: months.map((m) =>
          sum(
            shown.filter(
              (x) =>
                x.month === m &&
                (mode === "total" || (x[mode] || "未注明") === name),
            ),
          ),
        ),
        borderColor: colors[i % colors.length],
        backgroundColor: single
          ? colors[i % colors.length]
          : colors[i % colors.length] + "20",
        borderRadius: single ? 8 : 0,
        barPercentage: 0.55,
        pointRadius: 4,
        pointHoverRadius: 7,
        tension: 0.35,
        fill: !single && mode === "total",
      }));
    const compare = $("#comparePeriod").value,
      compareRows = comparisonData(compare);
    if (compare !== "none")
      datasets.push({
        label: compare === "year" ? "去年同期" : "上一周期",
        data: months.map((m, i) => {
          const cm = [...new Set(compareRows.map((x) => x.month))].sort()[i];
          return cm ? sum(compareRows.filter((x) => x.month === cm)) : 0;
        }),
        borderColor: "#94a3b8",
        backgroundColor: "#94a3b8",
        borderDash: [6, 5],
        borderRadius: 8,
        pointRadius: 3,
        tension: 0.35,
      });
    destroy("trend");
    const canvas = $("#trendChart");
    canvas.style.cursor = "pointer";
    charts.trend = new Chart(canvas, {
      type: single ? "bar" : "line",
      data: { labels: months.map((m) => `${Number(m.slice(5))}月`), datasets },
      options: {
        ...commonOptions(),
        onHover: (e) => {
          e.native.target.style.cursor = "pointer";
        },
      },
    });
  }
  function donutOptions(total, onClick, onLegendClick) {
    return {
      responsive: true,
      maintainAspectRatio: false,
      cutout: "58%",
      onHover: (e, items) => {
        e.native.target.style.cursor = items.length ? "pointer" : "default";
      },
      onClick,
      plugins: {
        legend: {
          position: "right",
          labels: { usePointStyle: true, boxWidth: 9 },
          onClick: onLegendClick,
        },
        tooltip: {
          ...tooltipCard(),
          callbacks: {
            label: (c) =>
              ` ${c.label}：${money(c.raw)}（${total ? ((c.raw / total) * 100).toFixed(1) : 0}%）`,
          },
        },
      },
    };
  }
  function donutData(data) {
    return {
      labels: data.map((x) => x[0]),
      datasets: [
        {
          data: data.map((x) => x[1]),
          backgroundColor: data.map((x, i) => colors[i % colors.length]),
          borderColor: "#fff",
          borderWidth: 3,
          hoverOffset: 10,
        },
      ],
    };
  }
  function typeDonut() {
    const data = group(shown, "type"),
      total = sum(shown),
      activate = (index) => {
        const label = data[index]?.[0];
        if (!label || label === "未注明" || !secondaryMap[label]) return;
        drillPath = [label];
        secondaryDonut();
      };
    destroy("type");
    const canvas = $("#typeChart");
    canvas.style.cursor = "pointer";
    charts.type = new Chart(canvas, {
      type: "doughnut",
      data: donutData(data),
      options: donutOptions(
        total,
        (e, items) => items.length && activate(items[0].index),
        (e, item) => activate(item.index),
      ),
    });
    secondaryDonut();
  }
  function secondaryDonut() {
    const isTertiary = drillPath.length > 1,
      rows = shown.filter(
        (x) =>
          (!drillPath[0] || x.type === drillPath[0]) &&
          (!drillPath[1] || x.secondaryType === drillPath[1]),
      ),
      keyName = isTertiary ? "tertiaryType" : "secondaryType",
      data = group(rows, keyName),
      total = sum(rows),
      activate = (index) => {
        if (isTertiary) return;
        const label = data[index]?.[0];
        if (!label || label === "未注明" || !tertiaryMap[label]) return;
        drillPath = [drillPath[0] || "", label];
        secondaryDonut();
      };
    $("#subTypeChartTitle").textContent =
      (isTertiary ? "三级支出分布" : "二级支出分布") +
      (drillPath[0] ? ` · ${drillPath[drillPath.length - 1]}` : "");
    $("#typeBreadcrumb").innerHTML =
      `<button data-depth="0">全部一级</button>` +
      (drillPath[0]
        ? `<span>›</span><button data-depth="1">${esc(drillPath[0])}</button>`
        : "") +
      (drillPath[1]
        ? `<span>›</span><button data-depth="2">${esc(drillPath[1])}</button>`
        : "");
    $("#typeBreadcrumb")
      .querySelectorAll("button")
      .forEach(
        (b) =>
          (b.onclick = () => {
            drillPath = drillPath.slice(0, Number(b.dataset.depth));
            secondaryDonut();
          }),
      );
    destroy("subType");
    const canvas = $("#subTypeChart");
    canvas.style.cursor = "pointer";
    charts.subType = new Chart(canvas, {
      type: "doughnut",
      data: donutData(data),
      options: donutOptions(
        total,
        (e, items) => items.length && activate(items[0].index),
        (e, item) => activate(item.index),
      ),
    });
  }
  function tertiaryRankBars() {
    const data = group(
        shown.filter((x) => String(x.tertiaryType || "").trim()),
        "tertiaryType",
      ).slice(0, 50),
      labels = data.map((x) => x[0]),
      values = data.map((x) => x[1]);
    destroy("tertiaryRank");
    const canvas = $("#tertiaryRankChart");
    canvas.parentElement.style.height = `${Math.max(360, data.length * 36)}px`;
    canvas.style.cursor = "pointer";
    charts.tertiaryRank = new Chart(canvas, {
      type: "bar",
      data: {
        labels,
        datasets: [{
          label: "支出金额",
          data: values,
          backgroundColor: labels.map((_, i) => colors[i % colors.length]),
          borderRadius: 6,
          barPercentage: 0.7,
        }],
      },
      options: {
        ...commonOptions(),
        indexAxis: "y",
        interaction: { mode: "nearest", axis: "y", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            ...tooltipCard(),
            callbacks: { label: (c) => ` 支出金额：${money(c.raw)}` },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: "#e9eef5" },
            ticks: { callback: (v) => "¥" + Number(v).toLocaleString() },
          },
          y: { grid: { display: false } },
        },
      },
    });
  }
  function storeBars() {
    const [s, e] = validRange(),
      months = monthsBetween(parseIso(s), parseIso(e)),
      stores = [...new Set(shown.map((x) => x.store || "未注明"))],
      datasets = stores.map((name, i) => ({
        type: "bar",
        label: name,
        data: months.map((m) =>
          sum(shown.filter((x) => x.month === m && x.store === name)),
        ),
        backgroundColor: colors[i % colors.length],
        borderRadius: 5,
      })),
      avg = months.length ? sum(shown) / months.length : 0;
    datasets.push({
      type: "line",
      label: "总支出月均",
      data: months.map(() => avg),
      borderColor: "#ef6b5b",
      borderDash: [6, 5],
      pointRadius: 0,
      borderWidth: 2,
    });
    destroy("store");
    charts.store = new Chart($("#storeChart"), {
      data: { labels: months.map((m) => `${Number(m.slice(5))}月`), datasets },
      options: commonOptions(),
    });
  }
  function momChart() {
    const [s, e] = validRange(),
      months = monthsBetween(parseIso(s), parseIso(e)),
      amounts = months.map((m) => sum(shown.filter((x) => x.month === m))),
      rates = amounts.map((v, i) =>
        i && amounts[i - 1]
          ? ((v - amounts[i - 1]) / amounts[i - 1]) * 100
          : null,
      );
    destroy("mom");
    charts.mom = new Chart($("#momChart"), {
      data: {
        labels: months.map((m) => `${Number(m.slice(5))}月`),
        datasets: [
          {
            type: "bar",
            label: "环比增长率",
            data: rates,
            yAxisID: "y1",
            backgroundColor: rates.map((v) => (v >= 0 ? "#f49b36" : "#20b486")),
            borderRadius: 5,
          },
          {
            type: "line",
            label: "月度支出",
            data: amounts,
            yAxisID: "y",
            borderColor: "#2082e9",
            backgroundColor: "#2082e920",
            tension: 0.35,
            pointRadius: 4,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { labels: { usePointStyle: true } },
          tooltip: {
            ...tooltipCard(),
            callbacks: {
              label: (c) =>
                c.dataset.yAxisID === "y1"
                  ? ` 环比：${c.raw === null ? "--" : c.raw.toFixed(1) + "%"}`
                  : ` 支出：${money(c.raw)}`,
            },
          },
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: "#e9eef5" },
            ticks: { callback: (v) => "¥" + Number(v).toLocaleString() },
          },
          y1: {
            position: "right",
            grid: { display: false },
            ticks: { callback: (v) => v + "%" },
          },
        },
      },
    });
  }
  function columnMenu() {
    const menu = $("#columnMenu");
    menu.innerHTML = columns
      .map(
        ([k, n]) =>
          `<label><input type="checkbox" value="${k}" ${visible.has(k) ? "checked" : ""}>${n}</label>`,
      )
      .join("");
    menu.querySelectorAll("input").forEach(
      (i) =>
        (i.onchange = () => {
          i.checked ? visible.add(i.value) : visible.delete(i.value);
          details(true);
        }),
    );
  }
  function tableData() {
    const q = $("#keyword").value.trim().toLowerCase(),
      typeKeys = new Set(["type", "secondaryType", "tertiaryType"]);
    return shown
      .filter(
        (x) =>
          (!q || String(x.item).toLowerCase().includes(q)) &&
          Object.entries(columnFilters).every(([k, v]) => {
            if (!v) return true;
            if (k === "date") {
              const parts = String(v).split(":"),
                mode =
                  parts.length > 1
                    ? parts[0]
                    : String(v).length === 7
                      ? "month"
                      : "day",
                value = parts.length > 1 ? parts.slice(1).join(":") : String(v);
              return mode === "month"
                ? String(x.date).startsWith(value)
                : String(x.date) === value;
            }
            return typeKeys.has(k)
              ? String(x[k] || "")
                  .toLowerCase()
                  .includes(String(v).toLowerCase())
              : String(x[k]) === v;
          }),
      )
      .sort((a, b) => {
        const av =
            sortKey === "amount"
              ? Number(a[sortKey])
              : String(a[sortKey] || ""),
          bv =
            sortKey === "amount"
              ? Number(b[sortKey])
              : String(b[sortKey] || "");
        return (av > bv ? 1 : av < bv ? -1 : 0) * sortDir;
      });
  }
  function groupedTableData() {
    const rows = tableData(),
      groups = [],
      seen = new Map();
    rows.forEach((row) => {
      const parentId = String(row._parentId || row.id),
        parent = all.find((x) => String(x.id) === parentId),
        hasChildren = Boolean(parent && subDetails(parent).length);
      if (!hasChildren) {
        groups.push({ id: parentId, row, children: [] });
        return;
      }
      let group = seen.get(parentId);
      if (!group) {
        group = { id: parentId, row: { ...parent, amount: 0 }, children: [] };
        seen.set(parentId, group);
        groups.push(group);
      }
      group.children.push(row);
      group.row.amount += Number(row.amount || 0);
    });
    return groups;
  }
  function columnTypeFilter(k, values) {
    const current = columnFilters[k] || "",
      label = {
        type: "一级类型",
        secondaryType: "二级类型",
        tertiaryType: "三级类型",
      }[k];
    return `<div class="column-type-filter" data-column-type="${k}"><button type="button" class="column-type-trigger" title="${esc(current || `全部${label}`)}">${esc(current || "全部")}</button><div class="column-type-menu"><input class="column-type-search" placeholder="搜索${label}"><div class="column-type-options"><button type="button" class="column-type-option ${current ? "" : "active"}" data-value="">全部${label}</button>${values.map((v) => `<button type="button" class="column-type-option ${current === v ? "active" : ""}" data-value="${esc(v)}">${esc(v)}</button>`).join("")}</div></div></div>`;
  }
  function updateSubtotal() {
    const active = columns.filter(([k]) => visible.has(k)),
      amountIndex = active.findIndex(([k]) => k === "amount"),
      total = sum(tableData());
    if (amountIndex < 0) {
      $("#detailFoot").innerHTML = "";
      return;
    }
    $("#detailFoot").innerHTML =
      "<tr>" +
      active
        .map(([k], i) =>
          i === amountIndex
            ? `<td class="subtotal-value">小计：${money(total)}</td>`
            : i === Math.max(0, amountIndex - 1)
              ? '<td style="text-align:right">当前筛选合计</td>'
              : "<td></td>",
        )
        .join("") +
      "<td></td></tr>";
  }
  function decorateDetails() {
    const keys = columns.filter(([k]) => visible.has(k)).map(([k]) => k),
      storeIndex = keys.indexOf("store"),
      buyerIndex = keys.indexOf("buyer"),
      itemIndex = keys.indexOf("item"),
      amountIndex = keys.indexOf("amount");
    $("#detailRows")
      .querySelectorAll("tr")
      .forEach((row) => {
        if (buyerIndex >= 0 && row.children[buyerIndex])
          row.children[buyerIndex].classList.add("buyer-cell");
        if (itemIndex >= 0 && row.children[itemIndex])
          row.children[itemIndex].classList.add("item-cell");
        if (amountIndex >= 0 && row.children[amountIndex])
          row.children[amountIndex].classList.add("amount-cell");
        if (storeIndex < 0 || !row.children[storeIndex]) return;
        const cell = row.children[storeIndex],
          name = cell.textContent.trim();
        cell.classList.add(
          name.includes("华侨城")
            ? "store-huaqiao"
            : name.includes("粤海")
              ? "store-yuehai"
              : name.includes("通用")
                ? "store-common"
                : "store-other",
        );
      });
  }
  function details(reset = false) {
    if (reset) page = 1;
    const active = columns.filter(([k]) => visible.has(k)),
      rawData = tableData(),
      data = groupedTableData(),
      size = Number($("#pageSize").value),
      pages = Math.max(1, Math.ceil(data.length / size));
    page = Math.min(page, pages);
    $("#detailHead").innerHTML =
      "<tr>" +
      active
        .map(
          ([k, n]) =>
            `<th class="col-${k}" data-sort="${k}">${n}${sortKey === k ? (sortDir === 1 ? " ↑" : " ↓") : ""}</th>`,
        )
        .join("") +
      '<th>操作</th></tr><tr class="column-filters">' +
      active
        .map(([k]) => {
          if (k === "item" || k === "amount")
            return `<th class="col-${k}"></th>`;
          const searchable = ["type", "secondaryType", "tertiaryType"].includes(
              k,
            ),
            vals = [...new Set(shown.map((x) => x[k]).filter(Boolean))].sort();
          if (k === "date") {
            const dates = vals,
              months = [...new Set(dates.map((v) => String(v).slice(0, 7)))];
            return `<th class="col-date"><select data-filter="date"><option value="">全部时间</option><optgroup label="按月">${months.map((v) => `<option value="month:${esc(v)}" ${columnFilters.date === `month:${v}` ? "selected" : ""}>${esc(v.replace("-", "年") + "月")}</option>`).join("")}</optgroup><optgroup label="按天">${dates.map((v) => `<option value="day:${esc(v)}" ${columnFilters.date === `day:${v}` ? "selected" : ""}>${esc(v)}</option>`).join("")}</optgroup></select></th>`;
          }
          if (searchable)
            return `<th class="col-${k}">${columnTypeFilter(k, vals)}</th>`;
          return `<th class="col-${k}"><select data-filter="${k}"><option value="">全部</option>${vals.map((v) => `<option value="${esc(v)}" ${columnFilters[k] === String(v) ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></th>`;
        })
        .join("") +
      "<th></th></tr>";
    const cell = (row, k, expandId = "", open = false) => {
        if (k === "amount") return money(row[k]);
        if (k === "item" && expandId)
          return `<button type="button" class="item-expand ${open ? "open" : ""}" data-expand-id="${esc(expandId)}"><span class="arrow">▶</span>${esc(row[k] || "查看支出明细")}</button>`;
        return esc(row[k]);
      },
      pageGroups = data.slice((page - 1) * size, page * size);
    $("#detailRows").innerHTML =
      pageGroups
        .map((group) => {
          const open = expandedExpenseRows.has(group.id),
            parent =
              '<tr class="' +
              (group.children.length ? "parent-detail-row" : "") +
              '">' +
              active
                .map(
                  ([k]) =>
                    `<td class="col-${k}">${cell(group.row, k, group.children.length ? group.id : "", open)}</td>`,
                )
                .join("") +
              `<td class="row-actions"><span class="row-action-buttons"><button type="button" class="text-btn row-edit" data-edit-id="${esc(group.id)}">修改</button><button type="button" class="text-btn row-delete" data-delete-id="${esc(group.id)}">删除</button></span></td></tr>`;
          const children = !open
            ? ""
            : group.children
                .map(
                  (child) =>
                    '<tr class="child-detail-row">' +
                    active
                      .map(
                        ([k]) =>
                          `<td class="col-${k}">${k === "amount" ? money(child.amount) : esc(child[k])}</td>`,
                      )
                      .join("") +
                    "<td></td></tr>",
                )
                .join("");
          return parent + children;
        })
        .join("") ||
      `<tr><td colspan="${active.length + 1}" class="empty">暂无匹配记录</td></tr>`;
    $("#pageInfo").textContent =
      `共 ${data.length.toLocaleString()} 笔，第 ${page}/${pages} 页`;
    $("#prevPage").disabled = page === 1;
    $("#nextPage").disabled = page === pages;
    const start = Math.max(1, Math.min(page - 2, pages - 4)),
      end = Math.min(pages, start + 4);
    $("#pageNumbers").innerHTML = Array.from(
      { length: end - start + 1 },
      (_, i) => start + i,
    )
      .map(
        (n) =>
          `<button class="${n === page ? "active" : ""}" data-page="${n}">${n}</button>`,
      )
      .join("");
    $("#detailHead")
      .querySelectorAll("[data-sort]")
      .forEach(
        (th) =>
          (th.onclick = () => {
            sortDir = sortKey === th.dataset.sort ? -sortDir : -1;
            sortKey = th.dataset.sort;
            details();
          }),
      );
    $("#detailHead")
      .querySelectorAll("[data-filter]")
      .forEach(
        (s) =>
          (s.onchange = () => {
            columnFilters[s.dataset.filter] = s.value;
            details(true);
          }),
      );
    $("#detailHead")
      .querySelectorAll("[data-column-type]")
      .forEach((root) => {
        const trigger = root.querySelector(".column-type-trigger"),
          search = root.querySelector(".column-type-search"),
          options = [...root.querySelectorAll(".column-type-option")];
        trigger.onclick = (e) => {
          e.stopPropagation();
          document
            .querySelectorAll(".column-type-filter.open")
            .forEach((x) => x !== root && x.classList.remove("open"));
          root.classList.toggle("open");
          if (root.classList.contains("open"))
            setTimeout(() => search.focus(), 0);
        };
        search.onclick = (e) => e.stopPropagation();
        search.oninput = () => {
          const q = search.value.trim().toLowerCase();
          let count = 0;
          options.forEach((option) => {
            const show = !q || option.textContent.toLowerCase().includes(q);
            option.style.display = show ? "block" : "none";
            if (show) count++;
          });
          let empty = root.querySelector(".column-type-empty");
          if (!count && !empty) {
            empty = document.createElement("div");
            empty.className = "column-type-empty";
            empty.textContent = "没有匹配类型";
            root.querySelector(".column-type-options").appendChild(empty);
          } else if (count && empty) empty.remove();
        };
        options.forEach(
          (option) =>
            (option.onclick = (e) => {
              e.stopPropagation();
              columnFilters[root.dataset.columnType] = option.dataset.value;
              details(true);
            }),
        );
      });
    $("#detailRows")
      .querySelectorAll("[data-expand-id]")
      .forEach(
        (b) =>
          (b.onclick = () => {
            const id = b.dataset.expandId;
            expandedExpenseRows.has(id)
              ? expandedExpenseRows.delete(id)
              : expandedExpenseRows.add(id);
            details();
          }),
      );
    $("#detailRows")
      .querySelectorAll("[data-edit-id]")
      .forEach((b) => (b.onclick = () => openExpenseEditor(b.dataset.editId)));
    $("#detailRows")
      .querySelectorAll("[data-delete-id]")
      .forEach((button) => {
        button.onclick = async () => {
          const id = button.dataset.deleteId,
            record = all.find((x) => String(x.id) === String(id));
          if (
            !record ||
            !window.confirm(
              `确定删除这条支出记录吗？\n${record.date} · ${record.item} · ${money(record.amount)}`,
            )
          )
            return;
          button.disabled = true;
          try {
            await window.CoffeeDB.removeExpense(id);
            all = all.filter((x) => String(x.id) !== String(id));
            expandedExpenseRows.delete(String(id));
            initFilters();
            render();
            toast("支出记录已删除");
          } catch (err) {
            button.disabled = false;
            toast("删除失败：" + err.message);
          }
        };
      });
  }
  function filterSummary() {
    const [s, e] = validRange(),
      parts = [
        `<span class="filter-summary-label">当前筛选</span>`,
        `<span class="filter-chip time">时间：${s} 至 ${e}</span>`,
        `<span class="filter-chip">门店：${picked.store.size ? [...picked.store].map(esc).join("、") : "全部门店"}</span>`,
        `<span class="filter-chip type">支出类型：${picked.type.size + picked.secondaryType.size + picked.tertiaryType.size ? [...picked.type, ...picked.secondaryType, ...picked.tertiaryType].map(esc).join("、") : "全部类型"}</span>`,
        `<span class="filter-chip buyer">采购人：${picked.buyer.size ? [...picked.buyer].map(esc).join("、") : "全部采购人"}</span>`,
      ];
    $("#activeFilters").innerHTML = parts.join("");
  }
  function render() {
    shown = current();
    page = 1;
    filterSummary();
    kpis();
    monthlyAverage();
    trend();
    typeDonut();
    tertiaryRankBars();
    storeBars();
    details();
    $("#detailCaption").textContent =
      `当前筛选条件共 ${shown.length.toLocaleString()} 条记录`;
  }
  const only2026 = (data) =>
    (Array.isArray(data) ? data : [])
      .filter(
        (x) =>
          String(x.date || "").startsWith("2026-") &&
          String(x.type || "").trim() !== "其他",
      )
      .map((x) => ({
        ...x,
        secondaryType: String(x.secondaryType || "").trim(),
        tertiaryType: String(x.tertiaryType || "").trim(),
        month: String(x.date).slice(0, 7),
      }));
  async function loadSample(force = false) {
    $("#loading").classList.add("show");
    try {
      await window.CoffeeExpenseTypes.ready();
      secondaryMap = window.CoffeeExpenseTypes.secondaryMap();
      tertiaryMap = window.CoffeeExpenseTypes.tertiaryMap();
      let remote = force ? [] : await window.CoffeeDB.listExpenses();
      if (remote.length && !force) all = only2026(remote);
      else {
        const saved = localStorage.getItem(key),
          seed =
            saved && !force
              ? JSON.parse(saved)
              : (await fetch("data/sample-expenses.json").then((r) => r.json()))
                  .records;
        all = only2026(seed);
        if (force) await window.CoffeeDB.replaceExpenses(all);
        else await window.CoffeeDB.upsertExpenses(all);
      }
      $("#sourceNote").textContent =
        `2026 年有效支出记录 ${all.length.toLocaleString()} 条，已剔除“其他”类型`;
      initFilters();
      setRange("current");
    } catch (e) {
      toast("数据读取失败：" + e.message);
    } finally {
      $("#loading").classList.remove("show");
    }
  }
  const col = (ref) =>
      [...(ref.match(/[A-Z]+/i) || ["A"])[0].toUpperCase()].reduce(
        (n, c) => n * 26 + c.charCodeAt(0) - 64,
        0,
      ) - 1,
    xml = (t) => new DOMParser().parseFromString(t, "application/xml");
  function dateOf(v) {
    if (/^\d+(\.\d+)?$/.test(String(v)) && Number(v) > 10000)
      return new Date(Date.UTC(1899, 11, 30) + Number(v) * 86400000)
        .toISOString()
        .slice(0, 10);
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? "" : iso(d);
  }
  async function parseXlsx(file) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer()),
      wb = xml(await zip.file("xl/workbook.xml").async("text")),
      rels = xml(await zip.file("xl/_rels/workbook.xml.rels").async("text")),
      sf = zip.file("xl/sharedStrings.xml"),
      shared = sf
        ? [...xml(await sf.async("text")).getElementsByTagName("si")].map((n) =>
            [...n.getElementsByTagName("t")]
              .map((t) => t.textContent || "")
              .join(""),
          )
        : [],
      links = new Map(
        [...rels.getElementsByTagName("Relationship")].map((x) => [
          x.getAttribute("Id"),
          x.getAttribute("Target"),
        ]),
      ),
      out = [];
    for (const sheet of wb.getElementsByTagName("sheet")) {
      const name = sheet.getAttribute("name");
      if (name === "采购记录") continue;
      const rid =
        sheet.getAttribute("r:id") ||
        sheet.getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "id",
        );
      let target = (links.get(rid) || "").replace(/^\//, "");
      if (!target.startsWith("xl/"))
        target = "xl/" + target.replace(/^\.\.\//, "");
      const entry = zip.file(target);
      if (!entry) continue;
      const rows = [
          ...xml(await entry.async("text")).getElementsByTagName("row"),
        ].map((r) => {
          const a = [];
          for (const cell of r.getElementsByTagName("c")) {
            const i = col(cell.getAttribute("r") || "A"),
              type = cell.getAttribute("t"),
              raw = cell.getElementsByTagName("v")[0]?.textContent ?? "";
            a[i] =
              type === "s"
                ? shared[Number(raw)] || ""
                : type === "inlineStr"
                  ? [...cell.getElementsByTagName("t")]
                      .map((t) => t.textContent || "")
                      .join("")
                  : raw;
          }
          return a;
        }),
        hi = rows.findIndex(
          (r) =>
            r.includes("购买金额") &&
            (r.includes("时间") || r.includes("支付时间")),
        );
      if (hi < 0) continue;
      const head = rows[hi],
        idx = (x) => head.indexOf(x),
        di = Math.max(idx("时间"), idx("支付时间")),
        modern = idx("采购人") >= 0;
      rows.slice(hi + 1).forEach((r, n) => {
        const date = dateOf(r[di]),
          amount = Number(
            String(r[idx("购买金额")] ?? "").replace(/[^\d.-]/g, ""),
          );
        if (!date || !Number.isFinite(amount)) return;
        const item = String(r[idx("购买物品")] || "未注明").trim();
        out.push({
          id: `${name}-${n}`,
          date,
          month: date.slice(0, 7),
          type: String(r[idx("类型")] || "未分类").trim(),
          channel: modern
            ? String(r[idx("渠道")] || "未注明").trim()
            : String(item.split("，")[0] || "未注明").trim(),
          buyer: modern
            ? String(r[idx("采购人")] || "未注明").trim()
            : "未注明",
          store: modern
            ? String(r[idx("门店")] || "未注明").trim()
            : item.includes("华侨城")
              ? "华侨城店"
              : item.includes("粤海")
                ? "粤海店"
                : "未注明",
          item,
          amount,
          source: name,
        });
      });
    }
    return out;
  }
  function parseCsv(text) {
    const rows = text
        .replace(/^\ufeff/, "")
        .split(/\r?\n/)
        .map((x) => x.split(",")),
      head = rows.shift().map((x) => x.trim()),
      i = (n) => head.indexOf(n);
    return rows
      .map((r, n) => {
        const date = dateOf(r[i("时间")] || r[i("支付时间")]),
          amount = Number(
            String(r[i("购买金额")] || "").replace(/[^\d.-]/g, ""),
          );
        return {
          id: `CSV-${n}`,
          date,
          month: date.slice(0, 7),
          type: r[i("类型")] || "未分类",
          channel: r[i("渠道")] || "未注明",
          buyer: r[i("采购人")] || "未注明",
          store: r[i("门店")] || "未注明",
          item: r[i("购买物品")] || "未注明",
          amount,
          source: "CSV导入",
        };
      })
      .filter((x) => x.date && Number.isFinite(x.amount));
  }
  function expenseTypes(primary = "", secondary = "", tertiary = "") {
    primary = String(primary || "").trim();
    secondary = String(secondary || "").trim();
    tertiary = String(tertiary || "").trim();
    if (!secondary && tertiary)
      secondary =
        Object.keys(tertiaryMap).find((k) =>
          tertiaryMap[k].includes(tertiary),
        ) || "";
    if (!secondary) {
      const parent = Object.keys(secondaryMap).find((k) =>
        secondaryMap[k].includes(primary),
      );
      if (parent) {
        secondary = primary;
        primary = parent;
      }
    }
    if (!primary && secondary)
      primary =
        Object.keys(secondaryMap).find((k) =>
          secondaryMap[k].includes(secondary),
        ) || "未分类";
    return {
      type: primary || "未分类",
      secondaryType: secondary,
      tertiaryType: tertiary,
    };
  }
  async function parseXlsxWithTypes(file) {
    const zip = await JSZip.loadAsync(await file.arrayBuffer()),
      wb = xml(await zip.file("xl/workbook.xml").async("text")),
      rels = xml(await zip.file("xl/_rels/workbook.xml.rels").async("text")),
      sf = zip.file("xl/sharedStrings.xml"),
      shared = sf
        ? [...xml(await sf.async("text")).getElementsByTagName("si")].map((n) =>
            [...n.getElementsByTagName("t")]
              .map((t) => t.textContent || "")
              .join(""),
          )
        : [],
      links = new Map(
        [...rels.getElementsByTagName("Relationship")].map((x) => [
          x.getAttribute("Id"),
          x.getAttribute("Target"),
        ]),
      ),
      out = [];
    for (const sheet of wb.getElementsByTagName("sheet")) {
      const name = sheet.getAttribute("name");
      if (name === "采购记录") continue;
      const rid =
        sheet.getAttribute("r:id") ||
        sheet.getAttributeNS(
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
          "id",
        );
      let target = (links.get(rid) || "").replace(/^\//, "");
      if (!target.startsWith("xl/"))
        target = "xl/" + target.replace(/^\.\.\//, "");
      const entry = zip.file(target);
      if (!entry) continue;
      const rows = [
          ...xml(await entry.async("text")).getElementsByTagName("row"),
        ].map((r) => {
          const a = [];
          for (const cell of r.getElementsByTagName("c")) {
            const i = col(cell.getAttribute("r") || "A"),
              type = cell.getAttribute("t"),
              raw = cell.getElementsByTagName("v")[0]?.textContent ?? "";
            a[i] =
              type === "s"
                ? shared[Number(raw)] || ""
                : type === "inlineStr"
                  ? [...cell.getElementsByTagName("t")]
                      .map((t) => t.textContent || "")
                      .join("")
                  : raw;
          }
          return a;
        }),
        hi = rows.findIndex(
          (r) =>
            r.includes("购买金额") &&
            (r.includes("时间") || r.includes("支付时间")),
        );
      if (hi < 0) continue;
      const head = rows[hi],
        idx = (x) => head.indexOf(x),
        di = Math.max(idx("时间"), idx("支付时间")),
        modern = idx("采购人") >= 0,
        pi = idx("一级支出类型") >= 0 ? idx("一级支出类型") : idx("类型"),
        si = idx("二级支出类型") >= 0 ? idx("二级支出类型") : idx("二级类型"),
        ti = idx("三级支出类型") >= 0 ? idx("三级支出类型") : idx("三级类型");
      rows.slice(hi + 1).forEach((r, n) => {
        const date = dateOf(r[di]),
          amount = Number(
            String(r[idx("购买金额")] ?? "").replace(/[^\d.-]/g, ""),
          );
        if (!date || !Number.isFinite(amount)) return;
        const item = String(r[idx("购买物品")] || "未注明").trim(),
          types = expenseTypes(
            r[pi],
            si >= 0 ? r[si] : "",
            ti >= 0 ? r[ti] : "",
          );
        out.push({
          id: `${name}-${n}`,
          date,
          month: date.slice(0, 7),
          ...types,
          channel: modern
            ? String(r[idx("渠道")] || "未注明").trim()
            : String(item.split("，")[0] || "未注明").trim(),
          buyer: modern
            ? String(r[idx("采购人")] || "未注明").trim()
            : "未注明",
          store: modern
            ? String(r[idx("门店")] || "未注明").trim()
            : item.includes("华侨城")
              ? "华侨城店"
              : item.includes("粤海")
                ? "粤海店"
                : "未注明",
          item,
          amount,
          source: name,
        });
      });
    }
    return out;
  }
  function parseCsvWithTypes(text) {
    const rows = text
        .replace(/^\ufeff/, "")
        .split(/\r?\n/)
        .map((x) => x.split(",")),
      head = rows.shift().map((x) => x.trim()),
      i = (n) => head.indexOf(n),
      pi = i("一级支出类型") >= 0 ? i("一级支出类型") : i("类型"),
      si = i("二级支出类型") >= 0 ? i("二级支出类型") : i("二级类型"),
      ti = i("三级支出类型") >= 0 ? i("三级支出类型") : i("三级类型");
    return rows
      .map((r, n) => {
        const date = dateOf(r[i("时间")] || r[i("支付时间")]),
          amount = Number(
            String(r[i("购买金额")] || "").replace(/[^\d.-]/g, ""),
          );
        return {
          id: `CSV-${n}`,
          date,
          month: date.slice(0, 7),
          ...expenseTypes(r[pi], si >= 0 ? r[si] : "", ti >= 0 ? r[ti] : ""),
          channel: r[i("渠道")] || "未注明",
          buyer: r[i("采购人")] || "未注明",
          store: r[i("门店")] || "未注明",
          item: r[i("购买物品")] || "未注明",
          amount,
          source: "CSV导入",
        };
      })
      .filter((x) => x.date && Number.isFinite(x.amount));
  }
  let editingExpenseId = "";
  let expenseModalSnapshot = "";
  function expenseFormSnapshot() {
    return JSON.stringify(
      [...$("#expenseForm").querySelectorAll("input,select,textarea")].map(
        (field) => [field.id || field.className, field.value],
      ),
    );
  }
  function selectOptions(values, current, placeholder = "请选择") {
    values = [...new Set([current, ...values].filter(Boolean))];
    return (
      `<option value="">${placeholder}</option>` +
      values
        .map(
          (v) =>
            `<option value="${esc(v)}" ${v === current ? "selected" : ""}>${esc(v)}</option>`,
        )
        .join("")
    );
  }
  function refreshDetailTotal() {
    const total = [
      ...$("#expenseDetailRows").querySelectorAll(".detail-amount"),
    ].reduce((n, x) => n + Number(x.value || 0), 0);
    $("#editTotal").value = money(total);
  }
  function matchExpenseType(item, primary = $("#editPrimaryType").value) {
    const normalized = String(item || "").trim().toLowerCase().replace(/\s+/g, "");
    if (!normalized || !primary) return null;
    const matched = window.CoffeeExpenseTypes.keywordEntries(primary)
      .flatMap((entry) => entry.keywords.map((keyword) => ({ ...entry, keyword: String(keyword).trim() })))
      .filter((entry) => entry.keyword && normalized.includes(entry.keyword.toLowerCase().replace(/\s+/g, "")))
      .sort((a, b) => b.keyword.length - a.keyword.length)[0];
    if (matched) return matched;
    if (primary === "餐饮食材") {
      const fruit = normalized.match(/石榴|芒果|蓝莓|草莓|树莓|蔓越莓|桑葚|苹果|雪梨|梨|西瓜|哈密瓜|香瓜|木瓜|菠萝|凤梨|橙|柑|橘|柠檬|青柠|葡萄|青提|荔枝|龙眼|百香果|火龙果|猕猴桃|桃|李子|香蕉|椰子/);
      if (fruit) return { secondary: "水果类", tertiary: fruit[0], keyword: fruit[0] };
    }
    return null;
  }
  function recognizeExpenseLines(text) {
    const ignored = /^(合计|总计|小计|实付|应付|优惠|找零|支付|订单号|日期|时间)\s*[：:]/;
    return String(text || "").split(/\r?\n/).map((line) => line.trim().replace(/^[·•*\-—]+\s*/, "")).filter(Boolean).flatMap((line) => {
      if (ignored.test(line)) return null;
      const bracketItems = [], bracketPattern = /([^()（）]+?)[（(]\s*[¥￥]?\s*(-?\d+(?:\.\d{1,2})?)\s*(?:元)?\s*[)）]/g;
      let bracketMatch;
      while ((bracketMatch = bracketPattern.exec(line))) {
        const item = bracketMatch[1].trim().replace(/(?:[xX×*]?\s*\d+)\s*$/, "").trim(), amount = Math.abs(Number(bracketMatch[2]));
        if (!item || !Number.isFinite(amount)) continue;
        const type = matchExpenseType(item);
        bracketItems.push({ item, amount, secondaryType: type?.secondary || "", tertiaryType: type?.tertiary || "" });
      }
      if (bracketItems.length) return bracketItems;
      const match = line.match(/(?:[：:\t,，]\s*|\s+)[¥￥]?\s*(-?\d+(?:\.\d{1,2})?)\s*(?:元)?\s*$/) || line.match(/^(.*?)[¥￥]\s*(-?\d+(?:\.\d{1,2})?)\s*(?:元)?\s*$/);
      if (!match) return null;
      const amount = Number(match[match.length - 1]), item = line.slice(0, match.index).replace(/[：:\t,，\s]+$/, "").trim();
      if (!item || !Number.isFinite(amount)) return null;
      const type = matchExpenseType(item);
      return { item, amount: Math.abs(amount), secondaryType: type?.secondary || "", tertiaryType: type?.tertiary || "" };
    }).filter(Boolean);
  }
  function parseRecognizedDate(value) {
    const text = String(value || "").trim(), base = $("#editDate").value || new Date().toISOString().slice(0, 10);
    let match = text.match(/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?:日)?$/);
    if (match) return `${match[1]}-${String(match[2]).padStart(2, "0")}-${String(match[3]).padStart(2, "0")}`;
    match = text.match(/^(\d{1,2})[/.月](\d{1,2})(?:日)?$/);
    if (match) return `${base.slice(0, 4)}-${String(match[1]).padStart(2, "0")}-${String(match[2]).padStart(2, "0")}`;
    return "";
  }
  function normalizeRecognizedStore(value) {
    const text = String(value || "").trim();
    if (text.includes("华侨城")) return "华侨城店";
    if (text.includes("粤海")) return "粤海店";
    return ["通用", "/"].includes(text) ? text : "";
  }
  function parseCompleteExpenseLine(line) {
    const merged = String(line || "").match(/^(\d{1,2}[-/]\d{1,2}|\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}:\d{2}|截图未显示)\s*[:：]\s*合并连写版[：:]\s*(.+)$/);
    if (merged) {
      const body = merged[2], totalMatch = body.match(/合计[：:]\s*[¥￥]?\s*([\d,，]+(?:\.\d{1,2})?)/);
      const amount = totalMatch ? Number(totalMatch[1].replace(/[,，]/g, "")) : NaN;
      const addrMatch = body.match(/地址[：:]\s*([^\n]+)/);
      const itemArea = body.replace(/\s*地址[：:].*$/, "").replace(/\s*合计[：:].*$/, "").trim();
      const pieces = itemArea.match(/[^¥￥]+?¥\s*\d+(?:\.\d{1,2})?/g) || [];
      const item = pieces.length ? pieces.map(s => {
        const m = s.match(/^(.*?)¥\s*(\d+(?:\.\d{1,2})?)$/);
        return m ? `${m[1].trim().replace(/[(（]赠品[)）]/g, "[赠品]")}(${m[2]})` : s.trim();
      }).filter(Boolean).join("、") : itemArea.replace(/[(（]赠品[)）]/g, "[赠品]");
      let primary = "餐饮食材";
      for (const p of Object.keys(secondaryMap)) {
        if (matchExpenseType(item, p)) { primary = p; break; }
      }
      const addrRaw = addrMatch ? addrMatch[1].trim() : "";
      const addr = addrRaw === "截图未显示" ? "" : addrRaw;
      const store = /华侨城/.test(addr) ? "华侨城店" : /粤海/.test(addr) ? "粤海店" : "华侨城店";
      const rawDate = merged[1], d0 = new Date();
      const todayLocal = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, '0')}-${String(d0.getDate()).padStart(2, '0')}`;
      let date = /^\d{1,2}:\d{2}$/.test(rawDate) || rawDate === "截图未显示" ? todayLocal
        : rawDate.length === 5 ? `${d0.getFullYear()}-${rawDate.replace("/", "-")}` : rawDate.replace(/\//g, "-");
      const dmCheck = date.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
      if (!dmCheck || +dmCheck[2] < 1 || +dmCheck[2] > 12 || +dmCheck[3] < 1 || +dmCheck[3] > 31) date = todayLocal;
      return { raw: line, date, rawDate, primary, channel: "微信", buyer: "啊清", store, rawStore: store, item, amount };
    }
    let fields = String(line || "").trim().split(/\t+|\s{2,}/).map((v) => v.trim()).filter(Boolean);
    if (fields.length < 7) {
      const compact = String(line || "").trim().match(/^(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(.+?)\s+([¥￥]?-?[\d,，]+(?:\.\d{1,2})?元?)$/);
      if (compact) fields = compact.slice(1);
    }
    if (fields.length < 7) return null;
    const amountText = fields.at(-1).replace(/[¥￥元,，\s]/g, ""), amount = Number(amountText);
    return {
      raw: line,
      date: parseRecognizedDate(fields[0]),
      rawDate: fields[0],
      primary: fields[1],
      channel: fields[2],
      buyer: fields[3],
      store: normalizeRecognizedStore(fields[4]),
      rawStore: fields[4],
      item: fields.slice(5, -1).join(" ").trim(),
      amount: Number.isFinite(amount) ? Math.abs(amount) : NaN,
    };
  }
  function showRecognizeFailures(failures = []) {
    let box = $("#recognizeFailures");
    if (!box) {
      box = document.createElement("div");
      box.id = "recognizeFailures";
      box.className = "recognize-failures";
      $(".recognize-actions").insertAdjacentElement("afterend", box);
    }
    box.innerHTML = failures.length
      ? `<strong>以下内容识别失败，请检查后手动补充：</strong><ul>${failures.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`
      : "";
    box.hidden = !failures.length;
  }
  function addExpenseDetailRow(detail = {}) {
    const primary = $("#editPrimaryType").value,
      secondaryValues = secondaryMap[primary] || [],
      row = document.createElement("tr"),
      rowKey = `type-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
    row.dataset.detailId =
      detail.id || `D${Date.now()}${Math.random().toString(16).slice(2, 6)}`;
    row.innerHTML = `<td><input class="detail-secondary" list="${rowKey}-secondary" value="${esc(detail.secondaryType || "")}" placeholder="搜索或选择二级类型"><datalist id="${rowKey}-secondary">${secondaryValues.map((v) => `<option value="${esc(v)}"></option>`).join("")}</datalist></td><td><input class="detail-tertiary" list="${rowKey}-tertiary" value="${esc(detail.tertiaryType || "")}" placeholder="搜索或选择三级类型"><datalist id="${rowKey}-tertiary"></datalist></td><td><div class="detail-item-tools"><input class="detail-item" value="${esc(detail.item || "")}" placeholder="输入具体物品"><button type="button" class="match-detail">匹配</button></div></td><td><input class="detail-amount" type="number" min="0" step="0.01" value="${Number(detail.amount || 0)}"></td><td><button type="button" class="remove-detail">删除</button></td>`;
    const secondary = row.querySelector(".detail-secondary"),
      tertiary = row.querySelector(".detail-tertiary"),
      refreshTertiary = () => {
        row.querySelector(`#${rowKey}-tertiary`).innerHTML = (
          tertiaryMap[secondary.value] || []
        )
          .map((v) => `<option value="${esc(v)}"></option>`)
          .join("");
      };
    refreshTertiary();
    secondary.onchange = () => {
      tertiary.value = "";
      refreshTertiary();
    };
    row.querySelector(".match-detail").onclick = () => {
      const item = row.querySelector(".detail-item").value.trim(), match = matchExpenseType(item, primary);
      if (!item) return toast("请先输入物品名称");
      if (!match) return toast("暂未匹配到类型，请手动选择或添加匹配关键词");
      secondary.value = match.secondary;
      refreshTertiary();
      tertiary.value = match.tertiary;
      toast(`已匹配：${match.secondary} › ${match.tertiary}`);
    };
    row.querySelector(".detail-amount").oninput = refreshDetailTotal;
    row.querySelector(".remove-detail").onclick = () => {
      row.remove();
      refreshDetailTotal();
    };
    $("#expenseDetailRows").appendChild(row);
    refreshDetailTotal();
  }
  function closeExpenseEditor() {
    $("#expenseModal").classList.remove("show");
    $("#expenseModal").setAttribute("aria-hidden", "true");
  }
  function openExpenseEditor(id) {
    const parent = all.find((x) => String(x.id) === String(id));
    if (!parent) return;
    editingExpenseId = parent.id;
    $("#expenseModalTitle").textContent = "修改支出记录";
    $("#expenseModalHint").textContent = "一级支出类型保持不变，可编辑二、三级分类及具体物品金额。";
    $("#editDate").value = parent.date || "";
    $("#editPrimaryType").innerHTML = selectOptions(
      Object.keys(secondaryMap),
      parent.type || "未分类",
      "选择一级支出类型",
    );
    $("#editPrimaryType").disabled = true;
    $("#editStore").value = String(parent.store || "").includes("华侨城")
      ? "华侨城店"
      : String(parent.store || "").includes("粤海")
        ? "粤海店"
        : parent.store === "通用"
          ? "通用"
          : "/";
    $("#editChannel").value = parent.channel || "";
    $("#editBuyer").value = ["啊清", "庆庆", "焕维"].includes(parent.buyer)
      ? parent.buyer
      : "/";
    $("#expenseDetailRows").innerHTML = "";
    $("#expenseRecognizeText").value = "";
    showRecognizeFailures();
    const rows =
      Array.isArray(parent.details) && parent.details.length
        ? parent.details
        : [
            {
              secondaryType: parent.secondaryType || "",
              tertiaryType: parent.tertiaryType || "",
              item: parent.item || "",
              amount: Number(parent.amount || 0),
            },
          ];
    rows.forEach(addExpenseDetailRow);
    $("#expenseModal").classList.add("show");
    $("#expenseModal").setAttribute("aria-hidden", "false");
    expenseModalSnapshot = expenseFormSnapshot();
  }
  function openNewExpense() {
    editingExpenseId = "";
    $("#expenseModalTitle").textContent = "添加支出";
    $("#expenseModalHint").textContent = "填写支出基本信息，并添加一条或多条具体支出明细。";
    $("#editDate").value = new Date().toISOString().slice(0, 10);
    $("#editPrimaryType").innerHTML = selectOptions(
      Object.keys(secondaryMap),
      "",
      "选择一级支出类型",
    );
    $("#editPrimaryType").disabled = false;
    $("#editStore").value = "华侨城店";
    $("#editChannel").value = "";
    $("#editBuyer").value = "啊清";
    $("#expenseDetailRows").innerHTML = "";
    $("#expenseRecognizeText").value = "";
    showRecognizeFailures();
    $("#expenseModal").classList.add("show");
    $("#expenseModal").setAttribute("aria-hidden", "false");
    expenseModalSnapshot = expenseFormSnapshot();
  }
  function detailValues() {
    return [...$("#expenseDetailRows").children]
      .map((row) => ({
        id: row.dataset.detailId,
        secondaryType: row.querySelector(".detail-secondary").value,
        tertiaryType: row.querySelector(".detail-tertiary").value,
        item: row.querySelector(".detail-item").value.trim(),
        amount: Number(row.querySelector(".detail-amount").value || 0),
      }))
      .filter((x) => x.item || x.amount);
  }
  $("#addExpenseDetail").onclick = () => addExpenseDetailRow();
  $(".expense-recognizer p").textContent = "可粘贴完整支出：时间、一级类型、渠道、采购人、门店、支出明细、支出总额（建议用制表符分隔）";
  $("#expenseRecognizeText").placeholder = "9月19日\t餐饮食材\t微信\t啊清\t粤海店\t粤海咖啡豆威士忌20包黑巧咖啡豆20包\t2537.2";
  $("#recognizeHint").textContent = "识别后会自动填写基本信息及明细，无法识别的内容将在下方提示";
  $("#recognizeExpenseDetails").onclick = () => {
    const source = $("#expenseRecognizeText").value.trim(), sourceLines = source.split(/\r?\n/).map((line) => line.trim()).filter(Boolean), failures = [];
    if (!sourceLines.length) return toast("请先输入需要识别的支出内容");
    const complete = parseCompleteExpenseLine(sourceLines[0]);
    let rows = [];
    if (complete) {
      const primaryTypes = Object.keys(secondaryMap), allowedBuyers = ["啊清", "庆庆", "焕维", "/"];
      if (complete.date) $("#editDate").value = complete.date;
      else failures.push(`支出时间：${complete.rawDate}`);
      if (primaryTypes.includes(complete.primary)) $("#editPrimaryType").value = complete.primary;
      else failures.push(`一级支出类型：${complete.primary}`);
      if (complete.channel) $("#editChannel").value = complete.channel;
      else failures.push("渠道为空");
      if (allowedBuyers.includes(complete.buyer)) $("#editBuyer").value = complete.buyer;
      else failures.push(`采购人：${complete.buyer}`);
      if (complete.store) $("#editStore").value = complete.store;
      else failures.push(`门店：${complete.rawStore}`);
      if (!complete.item) failures.push("支出明细为空");
      if (!Number.isFinite(complete.amount)) failures.push(`支出总额：${sourceLines[0].split(/\t+|\s{2,}/).at(-1) || "空"}`);
      if (complete.item && Number.isFinite(complete.amount)) {
        const type = matchExpenseType(complete.item, $("#editPrimaryType").value);
        rows.push({ item: complete.item, amount: complete.amount, secondaryType: type?.secondary || "", tertiaryType: type?.tertiary || "" });
      }
      sourceLines.slice(1).forEach((line) => {
        const parsed = recognizeExpenseLines(line);
        if (parsed.length) rows.push(...parsed); else failures.push(`未识别行：${line}`);
      });
    } else {
      sourceLines.forEach((line) => {
        const parsed = recognizeExpenseLines(line);
        if (parsed.length) rows.push(...parsed); else failures.push(`未识别行：${line}`);
      });
      if (!$("#editPrimaryType").value) failures.unshift("一级支出类型未填写");
    }
    showRecognizeFailures(failures);
    if (!rows.length) return toast("没有识别到可新增的支出明细");
    [...$("#expenseDetailRows").children].filter((row) => !row.querySelector(".detail-item").value.trim() && !Number(row.querySelector(".detail-amount").value || 0)).forEach((row) => row.remove());
    rows.forEach(addExpenseDetailRow);
    const matched = rows.filter((row) => row.secondaryType || row.tertiaryType).length;
    $("#recognizeHint").textContent = `已识别 ${rows.length} 条明细，其中 ${matched} 条自动匹配二、三级类型${failures.length ? `，${failures.length} 项需检查` : ""}`;
    toast(`识别成功：已新增 ${rows.length} 条支出明细`);
  };
  function parseBulkItemDetails(text, total, primary) {
    const source = String(text || "").trim(), details = [], unpriced = [];
    let lastIndex = 0, match;
    const cleanName = s => String(s || '').trim().replace(/^[、,，\s]+/, '').trim();
    const bracket = /([^()（）]+?)[（(]\s*[¥￥]?\s*(-?\d+(?:\.\d{1,2})?)\s*(?:元)?\s*[)）]/g;
    while ((match = bracket.exec(source))) {
      let segment = cleanName(match[1]).replace(/^(华侨城|粤海)/, "");
      const tailMatch = segment.match(/^(.*?)(\d+(?:\.\d{1,2})?)\s*([A-Za-z\u4e00-\u9fa5]{0,3})\s*$/);
      const item = cleanName(tailMatch && tailMatch[1].trim() ? tailMatch[1] : segment);
      const amount = Math.abs(Number(match[2])), type = matchExpenseType(item, primary);
      details.push({id:`BD-${Date.now()}-${Math.random().toString(16).slice(2,7)}`,item,amount,secondaryType:type?.secondary||"",tertiaryType:type?.tertiary||""});
      lastIndex = bracket.lastIndex;
    }
    const tail = source.slice(lastIndex).trim().replace(/^(华侨城|粤海)/, "");
    (tail.match(/[^\d()（）]+?\d+(?=[^\d()（）]|$)/g)||[]).forEach(x=>unpriced.push(x.replace(/\d+$/,"").trim()));
    const pricedTotal = details.reduce((n,x)=>n+x.amount,0), residual = Math.round((Number(total||0)-pricedTotal)*100)/100;
    if (unpriced.length) {
      const combined = unpriced.filter(Boolean).join("、"), type = matchExpenseType(combined, primary);
      details.unshift({id:`BD-${Date.now()}-${Math.random().toString(16).slice(2,7)}`,item:combined,amount:Math.max(0,residual),secondaryType:type?.secondary||"",tertiaryType:type?.tertiary||""});
    } else if (Math.abs(residual) > .009) {
      details.push({id:`BD-${Date.now()}-${Math.random().toString(16).slice(2,7)}`,item:"未拆分差额",amount:residual,secondaryType:"",tertiaryType:""});
    }
    if (!details.length && source) {
      const type=matchExpenseType(source,primary); details.push({id:`BD-${Date.now()}`,item:source,amount:Number(total||0),secondaryType:type?.secondary||"",tertiaryType:type?.tertiary||""});
    }
    return {details, priced:details.filter(x=>x.item!=="未拆分差额").length, residual, hasUnpriced:unpriced.length>0};
  }
  function bulkOptions(values,current){return values.map(v=>`<option value="${esc(v)}" ${v===current?'selected':''}>${esc(v)}</option>`).join('')}
  function addBulkPreviewRow(record={}) {
    const tr=document.createElement('tr');
    tr.innerHTML=`<td><input class="bulk-date" type="date" value="${esc(record.date||'')}"></td><td><select class="bulk-primary">${bulkOptions(Object.keys(secondaryMap),record.primary||'餐饮食材')}</select></td><td><input class="bulk-channel" value="${esc(record.channel||'微信')}"></td><td><select class="bulk-buyer">${bulkOptions(['啊清','庆庆','焕维','/'],record.buyer||'啊清')}</select></td><td><select class="bulk-store">${bulkOptions(['华侨城店','粤海店','通用','/'],record.store||'华侨城店')}</select></td><td><textarea class="bulk-item">${esc(record.item||'')}</textarea></td><td><input class="bulk-amount" type="number" min="0" step="0.01" value="${Number.isFinite(record.amount)?record.amount:''}"></td><td><span class="bulk-status">待检查</span></td><td><button type="button" class="bulk-remove">删除</button></td>`;
    const refresh=()=>{
      const date=tr.querySelector('.bulk-date').value,item=tr.querySelector('.bulk-item').value.trim(),amount=Number(tr.querySelector('.bulk-amount').value),primary=tr.querySelector('.bulk-primary').value,status=tr.querySelector('.bulk-status');
      const parsed=parseBulkItemDetails(item,amount,primary), errors=[];
      if(!date)errors.push('日期'); if(!primary)errors.push('类型'); if(!item)errors.push('物品'); if(!Number.isFinite(amount)||amount<=0)errors.push('金额');
      tr._details=parsed.details;
      if(errors.length){status.className='bulk-status error';status.textContent=`缺少${errors.join('、')}`}
      else if(parsed.hasUnpriced||Math.abs(parsed.residual)>.009){status.className='bulk-status warn';status.textContent=`${parsed.details.length}项·含差额`}
      else{status.className='bulk-status';status.textContent=`已拆${parsed.details.length}项`}
      updateBulkSummary();
    };
    tr.querySelectorAll('input,select,textarea').forEach(x=>x.addEventListener('change',refresh));
    tr.querySelector('.bulk-item').addEventListener('input',refresh); tr.querySelector('.bulk-amount').addEventListener('input',refresh);
    tr.querySelector('.bulk-remove').onclick=()=>{tr.remove();updateBulkSummary()};
    $('#bulkExpenseRows').appendChild(tr); refresh();
  }
  function updateBulkSummary(){
    const rows=[...$('#bulkExpenseRows').children],invalid=rows.filter(r=>r.querySelector('.bulk-status').classList.contains('error')).length;
    $('#bulkSaveSummary').textContent=rows.length?`共 ${rows.length} 笔，${invalid?`${invalid} 笔需要修正`:'可以保存'}`:'尚未识别数据';
    $('#saveBulkExpenses').disabled=!rows.length||invalid>0;
  }
  function closeBulkEditor(){ $('#bulkExpenseModal').classList.remove('show');$('#bulkExpenseModal').setAttribute('aria-hidden','true') }
  function formatOcrProductText(rawText) {
    return window.formatOcrOrderText ? window.formatOcrOrderText(rawText) : { text: String(rawText || ""), parsed: 0, items: 0, uncertain: 0 };
  }
  const ocrShareQuery=()=>{const sc=(new URLSearchParams(location.search).get('sharecode')||sessionStorage.getItem('wb_sharecode')||'');return sc?('?sharecode='+encodeURIComponent(sc)):''};
  const readFileAsBase64=file=>new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=()=>reject(new Error('图片读取失败'));r.readAsDataURL(file)});
  async function recognizeByBaidu(files,bar,label){
    const qs=ocrShareQuery();
    let cfgRes;
    try{cfgRes=await fetch('/api/ocr/config'+qs,{cache:'no-store'})}catch{throw new Error('云端识别服务连接失败')}
    if(!cfgRes.ok)throw new Error('云端识别服务不可用');
    const cfg=await cfgRes.json();
    if(!cfg.enabled)return {skipped:true};
    label.textContent='正在使用百度云端识别…';bar.style.width='15%';
    const images=[];
    for(let i=0;i<files.length;i++){
      images.push({name:files[i].name,base64:await readFileAsBase64(files[i])});
      bar.style.width=`${15+Math.round(35*(i+1)/files.length)}%`;
    }
    const res=await fetch('/api/ocr'+qs,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({images})});
    const payload=await res.json().catch(()=>null);
    if(!res.ok||!payload||!payload.ok)throw new Error(payload?.error?.message||'云端识别失败');
    bar.style.width='90%';
    return {text:String(payload.text||''),engine:'baidu',model:payload.model||'accurate'};
  }
  async function recognizeByLocal(files,bar,label){
    if(!window.Tesseract)throw new Error('图片识别组件加载失败，请检查网络后重试');
    const _qs=ocrShareQuery();
    let current=0;
    const worker=await Tesseract.createWorker(['chi_sim','eng'],1,{workerBlobURL:false,workerPath:'/vendor/tesseract-v601/worker.min.js'+_qs,corePath:'/vendor/tesseract-v601',langPath:'/vendor/tesseract-v601/lang',gzip:true,logger:m=>{const local=Number(m.progress||0),overall=(current+local)/files.length;bar.style.width=`${Math.round(overall*100)}%`;label.textContent=`正在识别第 ${Math.min(current+1,files.length)}/${files.length} 张：${m.status||'处理中'} ${Math.round(local*100)}%`}});
    let allText='';
    try{for(let idx=0;idx<files.length;idx++){const result=await worker.recognize(files[idx]);allText+=`${allText?'\n':''}===== 图片 ${idx+1} =====\n${result.data.text||''}`;current++;bar.style.width=`${Math.round(current/files.length*100)}%`}}finally{await worker.terminate()}
    return {text:allText,engine:'local'};
  }
  async function recognizeExpenseImages(files) {
    if(!files.length)return;
    const list=$('#expenseImageList'),progress=$('#expenseOcrProgress'),bar=progress.querySelector('i'),label=progress.querySelector('span');
    if(progress.dataset.running==='1'){toast('图片正在识别，请完成后再导入');return}
    progress.dataset.running='1';
    list.innerHTML='';list.hidden=false;progress.hidden=false;$('#expenseOcrResult').hidden=true;
    [...files].forEach(file=>{const row=document.createElement('div');row.className='image-file-item';row.innerHTML=`<img alt=""><span>${esc(file.name)}</span>`;row.querySelector('img').src=URL.createObjectURL(file);list.appendChild(row)});
    let result=null,cloudError='';
    try{
      try{result=await recognizeByBaidu(files,bar,label)}
      catch(e){cloudError=String(e?.message||e||'云端识别失败');console.warn('[OCR] 云端识别失败，回退本地：',cloudError)}
      if(!result||result.skipped||!result.text.trim()){
        label.textContent=cloudError?'云端识别不可用，正在切换本地识别…':'正在本地识别…';
        result=await recognizeByLocal(files,bar,label);
      }
      const formatted=formatOcrProductText(result.text);$('#expenseOcrText').value=formatted.text;$('#expenseOcrResult').hidden=false;
      const engineName=result.engine==='baidu'?'百度云端':'本地引擎';
      $('#expenseOcrHint').textContent=`已识别 ${formatted.parsed} 笔订单${formatted.items?`，共 ${formatted.items} 条商品`:''}${formatted.uncertain?`，${formatted.uncertain} 行需要核对`:''}（${engineName}）`;
      label.textContent=`识别完成：${files.length} 张图片（${engineName}）`;bar.style.width='100%';
      if(cloudError)toast(`云端识别不可用（${cloudError}），已自动切换本地识别，共提取 ${formatted.parsed} 笔订单`);
      else toast(`图片识别完成，共提取 ${formatted.parsed} 笔订单`);
    }catch(err){const reason=String(err?.message||err||'未知错误');label.textContent='识别失败：'+(cloudError?`云端 ${cloudError}；本地 ${reason}`:reason);bar.style.width='0';toast(reason.includes('network')||reason.includes('组件')?'识别资源加载失败，请刷新页面后重试':'图片识别失败，请更换清晰图片后重试')}finally{progress.dataset.running='0'}
  }
  const imageDrop=document.createElement('div');
  imageDrop.id='expenseImageDrop';imageDrop.className='image-drop-zone';imageDrop.tabIndex=0;
  imageDrop.innerHTML='<span class="drop-icon">⇧</span><div><b>把图片拖到这里自动上传识别</b><small>支持一次拖入多张 JPG、PNG、WEBP 等图片</small></div>';
  $('#expenseImageList').insertAdjacentElement('beforebegin',imageDrop);
  imageDrop.onclick=()=>$('#expenseImageFiles').click();
  imageDrop.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();$('#expenseImageFiles').click()}};
  ['dragenter','dragover'].forEach(name=>imageDrop.addEventListener(name,e=>{e.preventDefault();e.stopPropagation();imageDrop.classList.add('dragover')}));
  ['dragleave','dragend'].forEach(name=>imageDrop.addEventListener(name,e=>{e.preventDefault();e.stopPropagation();imageDrop.classList.remove('dragover')}));
  imageDrop.addEventListener('drop',e=>{
    e.preventDefault();e.stopPropagation();imageDrop.classList.remove('dragover');
    const dropped=[...e.dataTransfer.files],files=dropped.filter(f=>f.type.startsWith('image/'));
    if(!files.length){imageDrop.classList.add('invalid');setTimeout(()=>imageDrop.classList.remove('invalid'),700);return toast('请拖入 JPG、PNG、WEBP 等图片文件')}
    if(files.length<dropped.length)toast(`已忽略 ${dropped.length-files.length} 个非图片文件`);
    recognizeExpenseImages(files);
  });
  $('#expenseImageFiles').onchange=e=>{const files=[...e.target.files].filter(f=>f.type.startsWith('image/'));if(files.length)recognizeExpenseImages(files);e.target.value=''};
  $('#copyOcrText').onclick=async()=>{const text=$('#expenseOcrText').value.trim();if(!text)return toast('暂无可复制的识别文本');try{await navigator.clipboard.writeText(text);toast('识别文本已复制')}catch{ $('#expenseOcrText').select();document.execCommand('copy');toast('识别文本已复制') }};
  $('#useOcrText').onclick=()=>{const text=$('#expenseOcrText').value.trim();if(!text)return toast('暂无识别文本');$('#bulkExpenseText').value=($('#bulkExpenseText').value.trim()?$('#bulkExpenseText').value.trim()+'\n':'')+text;toast('已放入粘贴区，可继续补充时间、类型等信息')};
  $('#bulkAddExpense').onclick=()=>{$('#bulkExpenseText').value='';$('#bulkExpenseRows').innerHTML='';$('#bulkPreviewSection').hidden=true;$('#expenseImageList').innerHTML='';$('#expenseImageList').hidden=true;$('#expenseOcrProgress').hidden=true;$('#expenseOcrResult').hidden=true;$('#expenseOcrText').value='';updateBulkSummary();$('#bulkExpenseModal').classList.add('show');$('#bulkExpenseModal').setAttribute('aria-hidden','false')};
  $('#closeBulkExpenseModal').onclick=()=>{if($('#bulkExpenseRows').children.length&&!confirm('识别结果尚未保存，确定关闭吗？'))return;closeBulkEditor()};
  $('#appendBulkRow').onclick=()=>addBulkPreviewRow({date:new Date().toISOString().slice(0,10)});
  $('#parseBulkExpense').onclick=()=>{
    const lines=$('#bulkExpenseText').value.split(/\r?\n/).map(x=>x.trim()).filter(Boolean); if(!lines.length)return toast('请先粘贴支出数据');
    const validLines=lines.filter(x=>!/^#|^\[待核对\]/.test(x)); if(!validLines.length)return toast('未找到可解析的支出数据');
    $('#bulkExpenseRows').innerHTML=''; let failed=0;
    validLines.forEach(line=>{const r=parseCompleteExpenseLine(line);if(r&&r.date&&Number.isFinite(r.amount))addBulkPreviewRow(r);else failed++});
    $('#bulkPreviewSection').hidden=false; updateBulkSummary();
    toast(failed?`已识别 ${validLines.length-failed} 笔，${failed} 行未识别`:`已成功识别 ${validLines.length} 笔支出`);
  };
  $('#saveBulkExpenses').onclick=async()=>{
    const button=$('#saveBulkExpenses'),rows=[...$('#bulkExpenseRows').children]; if(!rows.length)return;
    const stamp=Date.now(),records=rows.map((tr,i)=>{
      const details=tr._details||[], secondaries=[...new Set(details.map(x=>x.secondaryType).filter(Boolean))],tertiaries=[...new Set(details.map(x=>x.tertiaryType).filter(Boolean))];
      return {id:`BULK-${stamp}-${i}-${Math.random().toString(16).slice(2,7)}`,date:tr.querySelector('.bulk-date').value,month:tr.querySelector('.bulk-date').value.slice(0,7),type:tr.querySelector('.bulk-primary').value,channel:tr.querySelector('.bulk-channel').value.trim()||'未注明',buyer:tr.querySelector('.bulk-buyer').value,store:tr.querySelector('.bulk-store').value,item:tr.querySelector('.bulk-item').value.trim(),amount:Number(tr.querySelector('.bulk-amount').value),source:'批量粘贴新增',details,secondaryType:secondaries.length===1?secondaries[0]:'',tertiaryType:tertiaries.length===1?tertiaries[0]:''};
    });
    try{button.disabled=true;button.textContent='保存中…';await window.CoffeeDB.upsertExpenses(records);all.unshift(...records);closeBulkEditor();initFilters();render();toast(`批量新增成功：已保存 ${records.length} 笔支出`)}catch(err){toast('批量保存失败：'+err.message)}finally{button.textContent='保存全部';button.disabled=false}
  };
  $("#addExpense").onclick = openNewExpense;
  $("#editPrimaryType").onchange = () => {
    $("#expenseDetailRows").innerHTML = "";
    if ($("#editPrimaryType").value) addExpenseDetailRow();
  };
  $("#closeExpenseModal").onclick = () => {
    if (
      expenseFormSnapshot() !== expenseModalSnapshot &&
      !window.confirm("表单已有修改，确定放弃并关闭吗？")
    )
      return;
    closeExpenseEditor();
  };
  $("#expenseForm").onsubmit = async (e) => {
    e.preventDefault();
    const existing = all.find(
        (x) => String(x.id) === String(editingExpenseId),
      ),
      rows = detailValues();
    if (!rows.length) {
      toast("请至少填写一条支出明细");
      return;
    }
    if (!$("#editPrimaryType").value) {
      toast("请选择一级支出类型");
      return;
    }
    const parent = existing || {
      id: `MANUAL-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      source: "手动新增",
    };
    parent.date = $("#editDate").value;
    parent.month = parent.date.slice(0, 7);
    parent.type = $("#editPrimaryType").value;
    parent.store = $("#editStore").value || "/";
    parent.channel = $("#editChannel").value.trim() || "未注明";
    parent.buyer = $("#editBuyer").value || "/";
    parent.details = rows;
    parent.amount = rows.reduce((n, x) => n + x.amount, 0);
    parent.item =
      rows.length === 1 ? rows[0].item : `${rows.length} 项支出明细`;
    const secondaries = [
        ...new Set(rows.map((x) => x.secondaryType).filter(Boolean)),
      ],
      tertiaries = [
        ...new Set(rows.map((x) => x.tertiaryType).filter(Boolean)),
      ];
    parent.secondaryType = secondaries.length === 1 ? secondaries[0] : "";
    parent.tertiaryType = tertiaries.length === 1 ? tertiaries[0] : "";
    try {
      await window.CoffeeDB.saveExpense(parent);
      if (!existing) all.unshift(parent);
      closeExpenseEditor();
      initFilters();
      render();
      toast(existing ? "支出记录修改成功" : "支出记录新增成功");
    } catch (err) {
      toast("保存失败：" + err.message);
    }
  };
  document.querySelectorAll(".multi-select").forEach(
    (root) =>
      (root.querySelector(".multi-trigger").onclick = () => {
        document
          .querySelectorAll(".multi-select.open")
          .forEach((x) => x !== root && x.classList.remove("open"));
        root.classList.toggle("open");
      }),
  );
  document.addEventListener("click", (e) => {
    if (
      !e.target.closest(".multi-select") &&
      !e.target.closest(".column-picker")
    ) {
      document
        .querySelectorAll(".multi-select.open")
        .forEach((x) => x.classList.remove("open"));
      $("#columnMenu")?.classList.remove("show");
    }
    if (!e.target.closest(".column-type-filter"))
      document
        .querySelectorAll(".column-type-filter.open")
        .forEach((x) => x.classList.remove("open"));
  });
  document.querySelectorAll("[data-range]").forEach(
    (b) =>
      (b.onclick = () => {
        $("#quickMonth").value = "";
        setRange(b.dataset.range);
      }),
  );
  $("#quickMonth").onchange = (e) => setQuickMonth(e.target.value);
  $("#startDate").onchange = $("#endDate").onchange = () => {
    $("#quickMonth").value = "";
    document
      .querySelectorAll("[data-range]")
      .forEach((b) => b.classList.remove("active"));
    debounceRender();
  };
  $("#comparePeriod").onchange = $("#trendMode").onchange = debounceRender;
  $("#resetFilter").onclick = () => {
    Object.values(picked).forEach((s) => s.clear());
    drillPath = [];
    $("#comparePeriod").value = "none";
    $("#trendMode").value = "store";
    $("#quickMonth").value = "";
    initFilters();
    setRange("current");
  };
  document.querySelectorAll("[data-view]").forEach(
    (button) =>
      (button.onclick = () => {
        document
          .querySelectorAll("[data-view]")
          .forEach((x) => x.classList.toggle("active", x === button));
        $("#chartsView").classList.toggle(
          "active",
          button.dataset.view === "charts",
        );
        $("#detailsView").classList.toggle(
          "active",
          button.dataset.view === "details",
        );
        if (button.dataset.view === "charts")
          Object.values(charts).forEach((chart) => chart?.resize());
        else details();
      }),
  );
  $("#keyword").oninput = () => details(true);
  $("#pageSize").onchange = () => details(true);
  $("#prevPage").onclick = () => {
    page--;
    details();
  };
  $("#nextPage").onclick = () => {
    page++;
    details();
  };
  $("#pageNumbers").onclick = (e) => {
    if (e.target.dataset.page) {
      page = Number(e.target.dataset.page);
      details();
    }
  };
  $("#uploadButton").onclick = () => {
    $("#fileInput").value = "";
    $("#fileInput").click();
  };
  $("#fileInput").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    $("#loading").classList.add("show");
    try {
      const parsed = file.name.toLowerCase().endsWith(".csv")
        ? parseCsvWithTypes(await file.text())
        : await parseXlsxWithTypes(file);
      all = only2026(parsed);
      if (!all.length) throw Error("未找到2026年的有效支出记录");
      await window.CoffeeDB.replaceExpenses(all);
      Object.values(picked).forEach((s) => s.clear());
      initFilters();
      setRange("current");
      toast("上传并保存到数据库成功");
    } catch (err) {
      toast("上传失败：" + err.message);
    } finally {
      $("#loading").classList.remove("show");
    }
  };
  document.querySelectorAll("[data-pending]").forEach(
    (x) =>
      (x.onclick = (e) => {
        e.preventDefault();
        toast("该功能正在建设中");
      }),
  );
  new MutationObserver(() => {
    updateSubtotal();
    decorateDetails();
  }).observe($("#detailRows"), { childList: true });
  loadSample();
})();
