try{const sc=new URLSearchParams(location.search).get('sharecode');if(sc)sessionStorage.setItem('wb_sharecode',sc)}catch(e){}
window.COFFEE_URL='';
window.COFFEE_PUBLIC_KEY='';
window.COFFEE_TRACKING=false;
if(!window.COFFEE_URL){
 const prefix='sunrise_preview_';
 const read=k=>JSON.parse(localStorage.getItem(prefix+k)||'[]');
 const save=(k,v)=>localStorage.setItem(prefix+k,JSON.stringify(v));
 const exists=k=>localStorage.getItem(prefix+k)!==null;
 const db=window.__demoCoffeeDB={requireSession:async()=>true};
 for(const [key,one] of Object.entries({Expenses:'Expense',Materials:'Material',Products:'Product',Sales:'Sale',StockMovements:'StockMovement',Inventory:'Inventory',Types:'Type'})){
  db['list'+key]=async()=>read(key);
  db['replace'+key]=async rows=>{save(key,rows);return rows};
  db['upsert'+key]=async rows=>{const map=new Map(read(key).map(x=>[String(x.id),x]));for(const x of rows)map.set(String(x.id),x);save(key,[...map.values()])};
  db['remove'+one]=async id=>save(key,read(key).filter(x=>String(x.id)!==String(id)));
 }
 db.saveExpense=async x=>{await db.upsertExpenses([x]);return x};
 // 每日出入库演示初始记录（与进销存明细统计表截图一致；仅在首次打开时写入）
 if(!exists('StockMovements'))save('StockMovements',[{id:'stock_seed_milk_20261230',date:'2026-12-30',direction:'入库',code:'XNXN',name:'鲜牛奶',spec:'950ml',unit:'瓶',quantity:20,unitPrice:6.95,amount:139,receiver:'吕庆庆',note:'演示初始记录'}]);
 // 本地预览演示数据：仅在首次打开（对应本地键不存在）时写入虚拟数据，用户改动不会被覆盖
 const seeds=[
  ['Expenses','data/sample-expenses.json'],
  ['Sales','data/sample-sales.json'],
  ['Materials','data/sample-materials.json'],
  ['Products','data/sample-products.json']
 ];
 let seedPromise=null;
 const ensureSeed=()=>seedPromise||(seedPromise=(async()=>{
  await Promise.all(seeds.map(async([key,url])=>{
   if(exists(key))return;
   try{const res=await fetch(url);if(!res.ok)return;const json=await res.json();save(key,Array.isArray(json)?json:(json.records||[]))}catch(e){console.warn('预览数据初始化跳过',url,e)}
  }));
 })());
 for(const [key] of Object.entries({Expenses:1,Materials:1,Products:1,Sales:1,Types:1})){
  const list=db['list'+key];
  db['list'+key]=async()=>{await ensureSeed();return list()};
 }
 db.resetPreview=async()=>{
  for(const [key] of seeds)localStorage.removeItem(prefix+key);
  localStorage.removeItem(prefix+'Types');
  localStorage.removeItem(prefix+'StockMovements');
  save('StockMovements',[{id:'stock_seed_milk_20261230',date:'2026-12-30',direction:'入库',code:'XNXN',name:'鲜牛奶',spec:'950ml',unit:'瓶',quantity:20,unitPrice:6.95,amount:139,receiver:'吕庆庆',note:'演示初始记录'}]);
  seedPromise=null;
  await ensureSeed();
 };
 db.clearPreview=async()=>{
  for(const [key] of seeds)save(key,[]);
  save('Types',[]);
  save('StockMovements',[]);
  seedPromise=null;
 };
}
