if(window.COFFEE_TRACKING===true){
(()=>{
  'use strict';
  if(window.__coffeeVisitorTracking)return;
  window.__coffeeVisitorTracking=true;
  document.addEventListener('DOMContentLoaded',()=>{
    const sidebar=document.querySelector('.sidebar');
    if(sidebar){
      const cur=location.pathname.split('/').pop()||'index.html';
      const ic='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
      const groups=[
        ['仓库管理','<path d="M3 9.5 12 4l9 5.5V20a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5Z"/><path d="M8 21v-6h8v6"/>',[['daily-stock.html','▤　每日出入库'],['inventory.html','◈　库存与成本'],['cost-management.html','￥　财务管理'],['purchase-analysis.html','▣　采购管理']]],
        ['数据分析','<path d="M4 20V11"/><path d="M10 20V4"/><path d="M16 20v-6"/><path d="M3 21h18"/>',[['sales-analysis.html','▥　商品销量分析'],['coupon-analysis.html','◇　优惠券及消费分析'],['order-analysis.html','▤　课消/吧消分析'],['recharge-analysis.html','▤　充值数据分析'],['coffee-card-analysis.html','▦　咖啡卡分析'],['bar-marketing-analysis.html','◆　吧台店庆营销分析']]]
      ];
      const link=([h,l])=>'<a class="nav-link'+(cur===h?' active':'')+'" href="'+h+'">'+l+'</a>';
      sidebar.innerHTML='<div class="nav-title">管理中心</div>'
        +'<a class="nav-link'+(cur==='index.html'?' active':'')+'" href="./">⌂　工作台</a>'
        +groups.map(([t,svg,ls])=>'<div class="nav-group"><div class="nav-group-title">'+ic+svg+'</svg><span>'+t+'</span></div>'+ls.map(link).join('')+'</div>').join('');
    }
    if(sidebar){const items=[['./','⌂　工作台'],['cost-management.html','￥　成本管理'],['purchase-analysis.html','▣　采购管理'],['sales-analysis.html','▥　商品销量分析'],['coupon-analysis.html','◇　优惠券及消费分析'],['order-analysis.html','▤　课消/吧消分析'],['recharge-analysis.html','▤　充值数据分析'],['coffee-card-analysis.html','▦　咖啡卡分析'],['bar-marketing-analysis.html','◆　吧台店庆营销分析']];const current=location.pathname.split('/').pop()||'index.html';sidebar.innerHTML='<div class="nav-title">管理中心</div>'+items.map(([href,label])=>`<a class="nav-link${current===(href==='./'?'index.html':href)?' active':''}" href="${href}">${label}</a>`).join('')}
    document.querySelectorAll('a[href="order-analysis.html"]').forEach(link=>{link.innerHTML=link.innerHTML.replace('订单消费分析','课消/吧消分析')});
    if(location.pathname.endsWith('/order-analysis')||location.pathname.endsWith('/order-analysis.html')){
      const title=document.querySelector('.page-head h1');
      if(title)title.textContent='课消/吧消分析';
      document.title='课消/吧消分析 - 日出咖啡馆管理平台';
    }
  });
  const endpoint='/api/visit-track',visitorKey='maidaguo_coffee_visitor_id',sessionKey='maidaguo_coffee_visit_session';
  let visitorId=localStorage.getItem(visitorKey),session;
  try{session=JSON.parse(sessionStorage.getItem(sessionKey)||'null')}catch{}
  if(!visitorId)visitorId=crypto.randomUUID();
  if(!session?.id||!session?.startedAt)session={id:crypto.randomUUID(),startedAt:new Date().toISOString()};
  localStorage.setItem(visitorKey,visitorId);sessionStorage.setItem(sessionKey,JSON.stringify(session));
  const pageViewId=crypto.randomUUID(),pageEnteredAt=new Date().toISOString(),pageStarted=Date.now();
  let activeMilliseconds=0,lastActiveAt=document.visibilityState==='visible'?Date.now():0;
  const updateActiveTime=()=>{if(lastActiveAt){activeMilliseconds+=Date.now()-lastActiveAt;lastActiveAt=0}};
  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible')lastActiveAt=Date.now();
    else{updateActiveTime();send('heartbeat',true)}
  });
  const pageDurationSeconds=()=>{const current=activeMilliseconds+(lastActiveAt?Date.now()-lastActiveAt:0);return Math.max(0,Math.floor(current/1000))};
  const payload=event=>JSON.stringify({event,visitorId,sessionId:session.id,startedAt:session.startedAt,pageViewId,pageEnteredAt,pageDurationSeconds:pageDurationSeconds(),path:location.pathname+location.search,referrer:document.referrer});
  function send(event,beacon=false){try{if(beacon&&navigator.sendBeacon){navigator.sendBeacon(endpoint,new Blob([payload(event)],{type:'application/json'}));return}fetch(endpoint,{method:'POST',headers:{'content-type':'application/json'},body:payload(event),keepalive:true,credentials:'same-origin'}).catch(()=>{})}catch{}}
  send('start');
  const timer=setInterval(()=>send('heartbeat'),15000);
  addEventListener('pagehide',()=>{clearInterval(timer);updateActiveTime();send('end',true)},{once:true});
})();

}