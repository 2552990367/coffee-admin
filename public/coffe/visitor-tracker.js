if(window.COFFEE_TRACKING===true){
(()=>{
  'use strict';
  if(window.__coffeeVisitorTracking)return;
  window.__coffeeVisitorTracking=true;
  document.addEventListener('DOMContentLoaded',()=>{
    const sidebar=document.querySelector('.sidebar');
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