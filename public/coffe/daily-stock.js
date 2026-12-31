/* 每日出入库 · 页面交互 */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const pad = n => String(n).padStart(2, '0');
  const dateLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const money = n => `¥${(Number(n) || 0).toFixed(2)}`;
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const state = {
    records: [],
    materials: [],
    products: [],
    editingId: null,
    lastAddedIds: [],
  };

  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2600);
  }

  function showFeedback(kind, html) {
    const box = $('voiceFeedback');
    box.hidden = false;
    box.className = 'quick-feedback ' + kind;
    box.innerHTML = html;
  }

  let loadSeq = 0;
  async function load() {
    const seq = ++loadSeq;
    const [records, materials, products] = await Promise.all([
      CoffeeDB.listStockMovements(),
      CoffeeDB.listMaterials(),
      CoffeeDB.listProducts(),
    ]);
    if (seq !== loadSeq) return;
    state.records = records || [];
    state.materials = materials || [];
    state.products = products || [];
    render();
  }

  function renderKpis() {
    const today = dateLocal();
    const month = today.slice(0, 7);
    const sum = (list, field) => list.reduce((acc, x) => acc + (Number(x[field]) || 0), 0);
    const todayRows = state.records.filter(x => x.date === today);
    const monthRows = state.records.filter(x => String(x.date).startsWith(month));
    const set = (id, val) => { $(id).textContent = val; };
    const tin = todayRows.filter(x => x.direction === '入库');
    const tout = todayRows.filter(x => x.direction === '出库');
    const min = monthRows.filter(x => x.direction === '入库');
    const mout = monthRows.filter(x => x.direction === '出库');
    set('kpiTodayInCount', tin.reduce((a, x) => a + (Number(x.quantity) || 0), 0));
    set('kpiTodayOutCount', tout.reduce((a, x) => a + (Number(x.quantity) || 0), 0));
    set('kpiMonthInCount', min.reduce((a, x) => a + (Number(x.quantity) || 0), 0));
    set('kpiMonthOutCount', mout.reduce((a, x) => a + (Number(x.quantity) || 0), 0));
    set('kpiTodayInAmount', money(sum(tin, 'amount')));
    set('kpiTodayOutAmount', money(sum(tout, 'amount')));
    set('kpiMonthInAmount', money(sum(min, 'amount')));
    set('kpiMonthOutAmount', money(sum(mout, 'amount')));
    const d = new Date();
    const week = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()];
    $('todayLine').textContent = `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${week}`;
  }

  function filteredRecords() {
    const date = $('filterDate').value;
    const dir = $('filterType').value;
    const kw = $('filterKeyword').value.trim().toLowerCase();
    return state.records.slice().sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .filter(x => (!date || x.date === date)
        && (!dir || x.direction === dir)
        && (!kw || [x.code, x.name, x.spec, x.receiver, x.note].some(v => String(v || '').toLowerCase().includes(kw))));
  }

  function render() {
    renderKpis();
    const rows = filteredRecords();
    const tbody = $('stockRows');
    tbody.innerHTML = rows.map(x => `<tr>
      <td>${esc(x.date)}</td>
      <td><span class="status ${x.direction === '出库' ? '' : 'active'}">${esc(x.direction)}</span></td>
      <td>${esc(x.code)}</td>
      <td><strong>${esc(x.name)}</strong></td>
      <td>${esc(x.spec)}</td>
      <td>${esc(x.unit)}</td>
      <td class="num">${esc(x.quantity)}</td>
      <td class="num">${Number(x.unitPrice) ? money(x.unitPrice) : ''}</td>
      <td class="num amount">${money(x.amount)}</td>
      <td>${esc(x.receiver)}</td>
      <td class="actions"><button class="text-btn" data-edit="${esc(x.id)}">编辑</button><button class="text-btn danger" data-del="${esc(x.id)}">删除</button></td>
    </tr>`).join('');
    $('stockEmpty').hidden = rows.length > 0;
    $('recordCount').textContent = `共 ${rows.length} 条`;
    const nameSet = new Set([
      ...state.records.map(x => x.name),
      ...state.materials.map(x => x.name),
      ...state.products.map(x => x.name),
    ].filter(Boolean));
    $('stockNameList').innerHTML = [...nameSet].map(n => `<option value="${esc(n)}"></option>`).join('');
  }

  function openModal(record) {
    state.editingId = record ? record.id : null;
    $('modalTitle').textContent = record ? '编辑出入库记录' : '新增出入库记录';
    $('fDate').value = record ? record.date : dateLocal();
    $('fDirection').value = record ? record.direction : '入库';
    $('fCode').value = record ? record.code || '' : '';
    $('fName').value = record ? record.name || '' : '';
    $('fSpec').value = record ? record.spec || '' : '';
    $('fUnit').value = record ? record.unit || '' : '';
    $('fQuantity').value = record ? record.quantity ?? '' : '';
    $('fUnitPrice').value = record && record.unitPrice ? record.unitPrice : '';
    $('fAmount').value = record ? record.amount ?? '' : '';
    $('fReceiver').value = record ? record.receiver || '' : '';
    $('fNote').value = record ? record.note || '' : '';
    $('stockModal').classList.add('show');
    setTimeout(() => $('fName').focus(), 30);
  }

  function closeModal() { $('stockModal').classList.remove('show'); state.editingId = null; }

  function autoAmount() {
    const q = Number($('fQuantity').value);
    const p = Number($('fUnitPrice').value);
    if (Number.isFinite(q) && Number.isFinite(p) && q > 0 && p > 0) {
      $('fAmount').value = (Math.round(q * p * 100) / 100).toFixed(2);
    }
  }

  async function handleParse() {
    const text = $('sentenceInput').value.trim();
    if (!text) { toast('请先用语音或文字输入一句话'); return; }
    const parsed = window.parseStockSentence(text, [state.records, state.materials, state.products]);
    if (!parsed.records.length) {
      showFeedback('warn', '未能自动识别完整记录，已为你打开填写表单，请补充产品与数量后保存。');
      openModal({ date: dateLocal(), direction: /出库|领用|发出/.test(text) ? '出库' : '入库', name: text.slice(0, 30), note: '待补充' });
      return;
    }
    try {
      await CoffeeDB.upsertStockMovements(parsed.records);
      await load();
      state.lastAddedIds = parsed.records.map(x => x.id);
      const desc = parsed.records.map(r => `${r.date} ${r.direction} ${r.name}${r.quantity}${r.unit}${money(r.amount)}`).join('；');
      showFeedback('ok', `已自动录入 ${parsed.records.length} 笔：${esc(desc)}${parsed.failed.length ? `（${parsed.failed.length} 句未识别）` : ''}<button class="undo" id="undoBtn" type="button">撤销本次录入</button>`);
      $('undoBtn').onclick = async () => {
        for (const id of state.lastAddedIds) await CoffeeDB.removeStockMovement(id);
        state.lastAddedIds = [];
        $('voiceFeedback').hidden = true;
        await load();
        toast('已撤销本次录入');
      };
      $('sentenceInput').value = '';
      toast(`已自动录入 ${parsed.records.length} 笔出入库记录`);
    } catch (e) {
      showFeedback('warn', '自动保存失败：' + esc(e.message || '请重试'));
    }
  }

  function initVoice() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const btn = $('voiceBtn');
    const tip = $('voiceTip');
    const ua = navigator.userAgent || '';
    const inWeChat = /MicroMessenger/i.test(ua);
    const isMobile = /Android|iPhone|iPad|iPod|Mobile|HarmonyOS/i.test(ua);

    const say = (kind, html) => {
      if (!tip) { toast(html.replace(/<[^>]+>/g, '')); return; }
      tip.hidden = false;
      tip.className = 'voice-tip' + (kind === 'info' ? ' info' : '');
      tip.innerHTML = html;
    };
    const hideTip = () => { if (tip) tip.hidden = true; };
    const focusInput = () => $('sentenceInput').focus();
    const keyHint = '直接点下方输入框，用手机键盘上的 🎤 语音键把话「说」成文字（微信和所有手机都支持），再点「识别并录入」。';

    // 手机端常驻轻提示：键盘语音始终可用
    if (isMobile) say('info', `<b>手机端语音录入：</b>${keyHint}`);

    // 微信内置浏览器（iOS 为 WKWebView）不允许网页调用语音识别，直接给出可用路径
    if (inWeChat) {
      btn.title = '微信内置浏览器不支持网页语音识别，请用键盘语音或到系统浏览器打开';
      btn.onclick = () => {
        say('warn', `<b>当前在微信内置浏览器，微信不支持网页直接调用语音识别。</b><br>请任选一种：<br>① ${keyHint}<br>② 点右上角「···」→「在浏览器打开」，在 Safari / 系统浏览器里再点 🎙 语音输入。`);
        focusInput();
      };
      return;
    }

    if (!SR) {
      btn.title = '当前浏览器不支持网页语音识别，请用键盘语音输入';
      btn.onclick = () => {
        say('warn', `<b>当前浏览器不支持网页语音识别。</b><br>${keyHint}`);
        focusInput();
      };
      return;
    }

    let recognition = null;
    const stopUi = () => {
      recognition = null;
      btn.classList.remove('recording');
      btn.textContent = '🎙 语音输入';
    };
    btn.onclick = () => {
      if (recognition) { try { recognition.stop(); } catch { stopUi(); } return; }
      recognition = new SR();
      recognition.lang = 'zh-CN';
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
      btn.classList.add('recording');
      btn.textContent = '⏹ 停止';
      toast('正在聆听，请说出出入库内容…');
      recognition.onresult = event => {
        const transcript = String(event.results?.[0]?.[0]?.transcript || '').trim();
        if (transcript) {
          hideTip();
          $('sentenceInput').value = transcript;
          handleParse();
        }
      };
      recognition.onerror = event => {
        const code = event.error || '';
        if (code === 'aborted') return;
        if (code === 'no-speech') { toast('没有听到声音，请靠近麦克风再试一次'); return; }
        if (code === 'not-allowed') {
          say('warn', `<b>麦克风权限被拒绝。</b><br>请在浏览器地址栏允许麦克风权限后重试；也可以${keyHint}`);
          return;
        }
        if (code === 'audio-capture') {
          say('warn', `<b>没有检测到麦克风。</b><br>请检查设备麦克风，或${keyHint}`);
          return;
        }
        if (code === 'network') {
          say('warn', `<b>浏览器语音服务连接失败（国内网络常无法访问该服务）。</b><br>${keyHint}`);
          return;
        }
        say('warn', `<b>当前环境无法使用网页语音识别（${esc(code || '未知原因')}）。</b><br>${keyHint}`);
      };
      recognition.onend = stopUi;
      try { recognition.start(); } catch {
        stopUi();
        say('warn', `<b>语音识别启动失败。</b><br>${keyHint}`);
      }
    };
  }

  function exportCsv() {
    const rows = filteredRecords();
    const header = ['日期', '入库/出库', '产品编码', '产品名称', '规格型号', '单位', '数量', '单价', '金额', '收货人', '备注'];
    const lines = [header.join(',')].concat(rows.map(x => [
      x.date, x.direction, x.code, x.name, x.spec, x.unit, x.quantity,
      x.unitPrice, x.amount, x.receiver, x.note,
    ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')));
    const blob = new Blob(['\ufeff' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `每日出入库_${dateLocal()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function bind() {
    $('addRecordBtn').addEventListener('click', e => { e.preventDefault(); openModal(null); });
    $('closeModalBtn').addEventListener('click', closeModal);
    $('cancelModalBtn').addEventListener('click', closeModal);
    $('stockModal').addEventListener('click', e => { if (e.target === $('stockModal')) closeModal(); });
    $('fQuantity').addEventListener('input', autoAmount);
    $('fUnitPrice').addEventListener('input', autoAmount);
    $('stockForm').addEventListener('submit', async e => {
      e.preventDefault();
      const rec = {
        id: state.editingId || 'stock_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8),
        date: $('fDate').value,
        direction: $('fDirection').value,
        code: $('fCode').value.trim(),
        name: $('fName').value.trim(),
        spec: $('fSpec').value.trim(),
        unit: $('fUnit').value.trim(),
        quantity: Number($('fQuantity').value),
        unitPrice: Number($('fUnitPrice').value) || 0,
        amount: Number($('fAmount').value) || 0,
        receiver: $('fReceiver').value.trim(),
        note: $('fNote').value.trim(),
      };
      if (!rec.date || !rec.name || !Number.isFinite(rec.quantity) || rec.quantity <= 0) {
        toast('请填写日期、产品名称与有效数量');
        return;
      }
      if (!rec.amount && rec.unitPrice) rec.amount = Math.round(rec.quantity * rec.unitPrice * 100) / 100;
      try {
        await CoffeeDB.upsertStockMovements([rec]);
        closeModal();
        await load();
        toast(state.editingId ? '记录已更新' : '记录已保存');
      } catch (err) { toast('保存失败：' + (err.message || '请重试')); }
    });
    $('stockRows').addEventListener('click', async e => {
      const edit = e.target.closest('[data-edit]');
      const del = e.target.closest('[data-del]');
      if (edit) {
        const rec = state.records.find(x => String(x.id) === edit.dataset.edit);
        if (rec) openModal(rec);
      } else if (del) {
        const rec = state.records.find(x => String(x.id) === del.dataset.del);
        if (rec && confirm(`确认删除 ${rec.date} ${rec.name} 这条出入库记录？`)) {
          await CoffeeDB.removeStockMovement(rec.id);
          await load();
          toast('记录已删除');
        }
      }
    });
    $('parseBtn').addEventListener('click', handleParse);
    $('sentenceInput').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleParse(); } });
    document.querySelectorAll('[data-example]').forEach(btn => btn.addEventListener('click', () => {
      $('sentenceInput').value = btn.dataset.example;
      $('sentenceInput').focus();
    }));
    ['filterDate', 'filterType', 'filterKeyword'].forEach(id => $(id).addEventListener('input', render));
    $('clearFilterBtn').addEventListener('click', () => {
      $('filterDate').value = '';
      $('filterType').value = '';
      $('filterKeyword').value = '';
      render();
    });
    $('exportBtn').addEventListener('click', exportCsv);
    initVoice();
  }

  (async function init() {
    bind();
    try {
      await CoffeeDB.requireSession?.();
      await load();
    } catch (e) {
      toast('数据读取失败：' + (e.message || '请重试'));
    }
  })();
})();
