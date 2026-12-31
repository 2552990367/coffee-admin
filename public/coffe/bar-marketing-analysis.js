const DATA = {"华侨城店":{"orders":300,"paid":4500,"aov":15,"stored":900,"storedRate":20,"recharge":900,"customers":30,"repeat":50,"channels":{"小程序/门店":2250,"淘宝闪购":500,"美团外卖":1250,"大众团购":500},"periods":{"0–9时":500,"10–13时":1500,"14–17时":1500,"18时后":1000}},"粤海店":{"orders":100,"paid":2500,"aov":25,"stored":125,"storedRate":5,"recharge":100,"customers":10,"repeat":15,"channels":{"小程序/门店":1500,"淘宝闪购":500,"美团外卖":250,"大众团购":250},"periods":{"0–9时":500,"10–13时":500,"14–17时":1000,"18时后":500}}};
const giftNames=["收蔵“福利”焦糖饼干","收藏“福利”焦糖饼干","披萨小饼干"];
const money=v=>'¥'+Number(v||0).toLocaleString('zh-CN',{maximumFractionDigits:0});
const num=v=>Number(v||0).toLocaleString('zh-CN');
const pct=(a,b)=>b?`${(a/b*100).toFixed(1)}%`:'0%';
const bar=(v,max,color='blue')=>`<i class="bar"><em class="${color}" style="width:${Math.max(2,v/max*100)}%"></em></i>`;
const normalize=n=>/加浓.*醒神.*美式/.test(n)?'美式咖啡':n;

Promise.all([
  fetch('data/bar-marketing-v2.json').then(r=>r.json()),
  fetch('data/sample-sales.json').then(r=>r.json()),
  fetch('data/coffee-cards.json').then(r=>r.json())
]).then(([marketing,sales,cards])=>render(marketing,sales,cards)).catch(err=>{
  document.querySelector('main').insertAdjacentHTML('afterbegin',`<div class="error">数据读取失败：${err.message}</div>`);
});

function render(marketing,sales,cards){
  const h=DATA.华侨城店,y=DATA.粤海店,total=h.paid+y.paid,totalOrders=h.orders+y.orders;
  document.getElementById('insightHero').innerHTML=`<div><span class="hero-tag">模拟数据 · 店庆分析</span><h2>华侨城要做高客单，粤海要做强回流</h2><p>华侨城贡献 <b>${pct(h.paid,total)}</b> 的吧台实付，但客单仅 <b>${money(h.aov)}</b>；粤海客单达到 <b>${money(y.aov)}</b>，储值占比却只有 <b>${y.storedRate}%</b>。因此不建议两店统一做“大额充值”，应分别用加购套餐与短周期复购机制解决问题。</p></div><div class="hero-action"><strong>不做全场折扣</strong><span>把优惠投给“加购”和“第二次消费”</span></div>`;
  const kpis=[['吧台实付',money(total),'两店合计'],['有效订单',num(totalOrders),'同订单号去重'],['整体客单',money(total/totalOrders),'粤海高于华侨城'],['储值支付',money(h.stored+y.stored),`占实付 ${pct(h.stored+y.stored,total)}`],['吧台充值本金',money(1000),'华侨城占90%'],['外部渠道实付',money(3250),`占实付 ${pct(3250,total)}`]];
  document.getElementById('kpiGrid').innerHTML=kpis.map((x,i)=>`<article><span>0${i+1}</span><b>${x[0]}</b><strong>${x[1]}</strong><small>${x[2]}</small></article>`).join('');
  const stores=[
    {name:'华侨城店',tone:'blue',tag:'规模强 · 客单待提升',d:h,good:['订单规模占全店 75%','储值支付占比 20%','充值复充率 50%'],bad:['客单仅 ¥15','外部渠道占 50%','咖啡强、餐食连带不足'],move:'主推“咖啡＋轻食”加价购；外卖做双件套餐；储值仅定向给30天内复购客。'},
    {name:'粤海店',tone:'orange',tag:'客单强 · 留存待提升',d:y,good:['客单 ¥25','下午时段贡献 40%','卡产品接受度较高'],bad:['储值支付仅 5%','充值复充率仅 15%','晚间消费贡献偏低'],move:'首单发7日回流券；用14天5次卡培养习惯；第三次核销再承接小额储值。'}
  ];
  document.getElementById('storeCards').innerHTML=stores.map(s=>`<article class="store-card ${s.tone}"><div class="store-top"><div><span>${s.tag}</span><h3>${s.name}</h3></div><strong>${money(s.d.paid)}</strong></div><div class="mini-kpi"><span>订单 <b>${num(s.d.orders)}</b></span><span>客单 <b>${money(s.d.aov)}</b></span><span>储值占比 <b>${s.d.storedRate}%</b></span></div><div class="diagnosis"><div><h4>优势</h4>${s.good.map(x=>`<p>✓ ${x}</p>`).join('')}</div><div><h4>问题</h4>${s.bad.map(x=>`<p>! ${x}</p>`).join('')}</div></div><div class="prescription"><b>经营处方</b><p>${s.move}</p></div></article>`).join('');
  renderBars('channelAnalysis','channels'); renderBars('timeAnalysis','periods');
  renderYears(sales);
  const cardRows=cardStats(cards);
  document.getElementById('customerAssets').innerHTML=`<div class="asset-compare"><div><span>华侨城</span><b>复充率 ${h.repeat}%</b><small>${h.customers}位充值客户 · ${cardRows.华侨城店.total}张咖啡卡</small>${bar(h.repeat,55)}</div><div><span>粤海</span><b>复充率 ${y.repeat}%</b><small>${y.customers}位充值客户 · ${cardRows.粤海店.total}张咖啡卡</small>${bar(y.repeat,55,'orange')}</div></div><div class="finding"><b>关键发现</b><p>粤海发卡量更高，但复充明显偏低，说明“有卡”没有自动变成“长期留存”。先用短周期卡促成连续消费，再在第3次到店时引导储值，转化路径更短。</p></div>`;
  const campaigns=[
    ['A','粤海新客 · 7日回流券','首单后自动发券：7天内第二杯减5元；仅限小程序/门店，不与其他券叠加。','拉动首次→二次购买','二购率 ≥ 22%'],
    ['B','粤海通勤饮品5次卡','14天有效，建议测试 ¥69–79；美式直接核销，拿铁/澳白补差价。','建立短周期饮用习惯','核销率 ≥ 65%'],
    ['C','华侨城咖啡加价购','购买美式/拿铁后，+6元换面包或+10元换热压轻食；收银页与柜台同时推荐。','把低客单转成组合消费','连带率 ≥ 18%'],
    ['D','华侨城外卖双件套餐','淘宝闪购/美团分别上“2杯咖啡”“咖啡+轻食”，套餐优惠控制在原价8%内。','提高平台客单并分摊配送成本','外卖客单 +12%'],
    ['E','第三次消费转储值','短卡第3次核销或30天第3单时，推188元轻储值，赠定时加购券而非直接送钱。','把活跃客户转为长期资产','转储值率 ≥ 10%'],
    ['F','下午场景化主推','粤海14–17时主推“下午提神/亲子等候”组合；华侨城10–13时主推午间咖啡轻食。','按门店高峰匹配商品','时段销售 +10%']
  ];
  document.getElementById('campaignCards').innerHTML=campaigns.map(x=>`<article><span>${x[0]}</span><h3>${x[1]}</h3><p>${x[2]}</p><div><small>${x[3]}</small><b>${x[4]}</b></div></article>`).join('');
  const rows=[['华侨城·门店','客单低','咖啡+轻食加价购','+¥6 / +¥10','连带率、客单价'],['华侨城·外卖','平台占比高','双杯/咖啡轻食套餐','优惠≤8%','外卖客单、毛利'],['粤海·新客','二次消费弱','7日回流券','第二杯减¥5','7日二购率'],['粤海·熟客','储值渗透低','14天5次卡→188储值','¥69–79 / ¥188','核销率、转储值率'],['两店·沉睡客','缺少召回理由','限定回归券','满¥25减¥6','召回率、增量毛利']];
  document.getElementById('strategyRows').innerHTML=rows.map(r=>`<tr>${r.map((v,i)=>`<td class="c${i}">${v}</td>`).join('')}</tr>`).join('');
  document.getElementById('timeline').innerHTML=[['第1周','配置套餐、回流券与埋点；员工统一推荐话术'],['第2周','两店各做50–100单小样本测试，不扩大折扣'],['第3周','保留高转化活动，按渠道调整商品与价格'],['第4周','复盘二购、客单、毛利；优胜方案转常态机制']].map(x=>`<div><b>${x[0]}</b><p>${x[1]}</p></div>`).join('');
  document.getElementById('guardrails').innerHTML=['活动看增量毛利，不只看销售额','次卡有效期保持14–30天，避免长期负债','储值权益用限时券和加购券，少用无门槛赠金','每店同时只保留1个主活动，便于判断效果','赠品“焦糖饼干、披萨小饼干”不计入销量机会'].map(x=>`<p>✓ ${x}</p>`).join('');
}

function renderBars(id,key){
  const names=Object.keys(DATA),labels=[...new Set(names.flatMap(n=>Object.keys(DATA[n][key])))];
  const max=Math.max(...labels.flatMap(l=>names.map(n=>DATA[n][key][l]||0)));
  document.getElementById(id).innerHTML=names.map((n,idx)=>`<div class="bar-group"><h3>${n}<small>${key==='channels'?'渠道实付':'时段实付'}</small></h3>${labels.map(l=>{const v=DATA[n][key][l]||0;return `<div class="metric-row"><span>${l}</span><div>${bar(v,max,idx?'orange':'blue')}</div><b>${money(v)}</b></div>`}).join('')}</div>`).join('');
}
function renderYears(sales){
  const records=Array.isArray(sales)?sales:(sales.records||sales.data||[]);
  const years=[2026,2025];
  const build=year=>{
    const map={}; records.forEach(r=>{const date=String(r.month||r.月份||r.date||r.日期||''); if(!date.includes(String(year)))return; const raw=String(r.productName||r.商品名称||r.name||'').trim(); if(!raw||giftNames.some(g=>raw.includes(g)))return; const name=normalize(raw); const qty=Number(r.netSalesQuantity??r.salesQuantity??r.quantity??r.销量??r.qty??0); const amount=Number(r.netSalesAmount??r.salesAmount??r.amount??r.销售金额??0); map[name]??={qty:0,amount:0}; map[name].qty+=qty; map[name].amount+=amount;});
    return Object.entries(map).map(([name,v])=>({name,...v})).sort((a,b)=>b.qty-a.qty).slice(0,8);
  };
  document.getElementById('yearOpportunities').innerHTML=`<div class="tabs">${years.map((y,i)=>`<button class="${i?'':'active'}" data-year="${y}">${y}年</button>`).join('')}</div><div id="yearList"></div><div class="opportunity-note"><b>商品策略</b><p>美式是两店共同流量入口；华侨城用它承接轻食加购，粤海用它设计短周期次卡。拿铁、澳白适合作为补差升级，而不是继续压低美式单价。</p></div>`;
  const show=y=>{const list=build(y),max=Math.max(1,...list.map(x=>x.qty)); document.getElementById('yearList').innerHTML=list.length?list.map((x,i)=>`<div class="product-row"><span>${i+1}</span><b>${x.name}</b><div>${bar(x.qty,max,i<3?'orange':'blue')}</div><strong>${num(x.qty)}件</strong><small>${money(x.amount)}</small></div>`).join(''):'<div class="empty">该年度暂无可用销量数据</div>';};
  show(2026); document.querySelectorAll('.tabs button').forEach(btn=>btn.onclick=()=>{document.querySelectorAll('.tabs button').forEach(x=>x.classList.remove('active'));btn.classList.add('active');show(Number(btn.dataset.year));});
}
function cardStats(cards){
  const rows=Array.isArray(cards)?cards:(cards.records||cards.data||[]),out={华侨城店:{total:0},粤海店:{total:0}};
  rows.forEach(r=>{const raw=String(r.store||r.门店||r.shop||''); const k=raw.includes('粤海')?'粤海店':'华侨城店'; out[k].total++;}); return out;
}
