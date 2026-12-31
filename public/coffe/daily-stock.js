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

  /* ---------- 语音识别辅助：采样率转换 / PCM 编码 ---------- */
  function downsampleTo16k(input, inRate) {
    if (!inRate || inRate <= 16000) return input;
    const ratio = inRate / 16000;
    const outLen = Math.floor(input.length / ratio);
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(Math.floor((i + 1) * ratio), input.length);
      let sum = 0;
      for (let j = start; j < end; j++) sum += input[j];
      out[i] = sum / Math.max(1, end - start);
    }
    return out;
  }
  function floatToPcm16(f32) {
    const out = new Int16Array(f32.length);
    for (let i = 0; i < f32.length; i++) {
      const x = Math.max(-1, Math.min(1, f32[i]));
      out[i] = x < 0 ? Math.round(x * 0x8000) : Math.round(x * 0x7fff);
    }
    return out;
  }
  function pcmToBase64(pcm) {
    const bytes = new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
  }
  // 语音识别服务是否已开通（服务端配置百度短语音后为 true）
  const speechCfgPromise = fetch('/api/speech/config', { credentials: 'same-origin' })
    .then(r => (r.ok ? r.json() : null)).catch(() => null);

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
    const resetBtn = () => { btn.classList.remove('recording'); btn.disabled = false; btn.textContent = '🎙 语音输入'; };

    // 手机端常驻轻提示：键盘语音始终可用
    if (isMobile) say('info', `<b>手机端语音录入：</b>${keyHint}`);

    let speechCfg = null;
    let serverRec = null;   // 服务端语音录音中：{ finish(), cancel() }
    let recognizing = false;

    /* ----- 方式一：录音上传 → 服务端语音识别（微信内也可用，需服务端已开通） ----- */
    async function startServerRecording() {
      const maxSec = Math.max(5, Math.min(60, Number(speechCfg.maxSeconds) || 30));
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        say('warn', `<b>当前环境无法调用麦克风录音。</b><br>${keyHint}`);
        return;
      }
      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (err) {
        const name = err && err.name || '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
          say('warn', `<b>麦克风权限被拒绝。</b><br>请在微信/浏览器弹出的提示里允许使用麦克风后重试；也可以${keyHint}`);
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          say('warn', `<b>没有检测到麦克风。</b><br>请检查设备麦克风，或${keyHint}`);
        } else {
          say('warn', `<b>当前环境无法调用麦克风录音（${esc(name || '未知原因')}）。</b><br>${keyHint}`);
        }
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      let ctx, source, proc, mute;
      try {
        ctx = new AC();
        if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
        source = ctx.createMediaStreamSource(stream);
        proc = ctx.createScriptProcessor(4096, 1, 1);
        mute = ctx.createGain();
        mute.gain.value = 0;
      } catch (err) {
        stream.getTracks().forEach(t => t.stop());
        if (ctx) { try { ctx.close(); } catch {} }
        say('warn', `<b>当前环境无法录音。</b><br>${keyHint}`);
        return;
      }
      const inRate = ctx.sampleRate;
      const chunks = [];
      let total = 0;
      let ended = false;
      const limitSamples = maxSec * inRate;
      proc.onaudioprocess = ev => {
        if (ended) return;
        const data = ev.inputBuffer.getChannelData(0);
        chunks.push(new Float32Array(data));
        total += data.length;
        if (total >= limitSamples) finish();
      };
      source.connect(proc);
      proc.connect(mute);
      mute.connect(ctx.destination);
      btn.classList.add('recording');
      btn.textContent = '⏹ 说完了';
      toast(`正在录音（最长 ${maxSec} 秒），说完点「说完了」`);
      serverRec = { finish, cancel: () => { cleanup(); resetBtn(); } };

      function cleanup() {
        ended = true;
        try { proc.disconnect(); } catch {}
        try { source.disconnect(); } catch {}
        try { mute.disconnect(); } catch {}
        stream.getTracks().forEach(t => t.stop());
        try { ctx.close(); } catch {}
        serverRec = null;
      }

      async function finish() {
        if (ended) return;
        cleanup();
        if (total < inRate * 0.25) { resetBtn(); toast('录音太短，请说完整一句后再点「说完了」'); return; }
        const all = new Float32Array(total);
        let off = 0;
        for (const c of chunks) { all.set(c, off); off += c.length; }
        btn.disabled = true;
        btn.textContent = '⏳ 识别中…';
        try {
          const pcm = floatToPcm16(downsampleTo16k(all, inRate));
          const res = await fetch('/api/speech', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audio: pcmToBase64(pcm), sampleRate: 16000 }),
          });
          const json = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(json?.error?.message || '语音识别失败，请重试');
          const text = String(json.text || '').trim();
          if (!text) throw new Error('没有识别到语音，请再说一次');
          hideTip();
          $('sentenceInput').value = text;
          resetBtn();
          await handleParse();
        } catch (err) {
          resetBtn();
          toast(err.message || '语音识别失败，请重试');
        }
      }
    }

    /* ----- 方式二：浏览器自带语音识别（Safari / Chrome 等，微信内不可用） ----- */
    let recognition = null;
    const stopWebSpeechUi = () => { recognition = null; resetBtn(); };
    function startWebSpeech() {
      if (recognition) { try { recognition.stop(); } catch { stopWebSpeechUi(); } return; }
      if (recognizing) return;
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
      recognition.onend = stopWebSpeechUi;
      try { recognition.start(); } catch {
        stopWebSpeechUi();
        say('warn', `<b>语音识别启动失败。</b><br>${keyHint}`);
      }
    }

    btn.onclick = async () => {
      if (serverRec) { serverRec.finish(); return; }
      if (recognizing) return;
      if (!speechCfg) {
        recognizing = true;
        try { speechCfg = await speechCfgPromise; } finally { recognizing = false; }
      }
      if (speechCfg && speechCfg.enabled) {
        await startServerRecording();
        return;
      }
      // 服务端语音未开通：降级为微信提示 / 浏览器语音识别
      if (inWeChat) {
        say('warn', `<b>当前在微信内置浏览器，微信不支持网页直接调用语音识别。</b><br>请任选一种：<br>① ${keyHint}<br>② 点右上角「···」→「在浏览器打开」，在 Safari / 系统浏览器里再点 🎙 语音输入。`);
        focusInput();
        return;
      }
      if (!SR) {
        say('warn', `<b>当前浏览器不支持网页语音识别。</b><br>${keyHint}`);
        focusInput();
        return;
      }
      startWebSpeech();
    };

    speechCfgPromise.then(cfg => {
      if (cfg && cfg.enabled) {
        btn.title = `点击开始说话，自动转成文字（最长 ${cfg.maxSeconds || 30} 秒）`;
        if (isMobile) hideTip();
      } else if (inWeChat) {
        btn.title = '微信内置浏览器不支持网页语音识别，请用键盘语音或到系统浏览器打开';
      }
    });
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
