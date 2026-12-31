(()=>{
'use strict';
if(!window.__coffeeVisitorTracking){const tracker=document.createElement('script');tracker.src='visitor-tracker.js?v=20260919a';document.head.appendChild(tracker)}
const projectUrl=window.COFFEE_URL||'http://127.0.0.1:54321',publishableKey=window.COFFEE_PUBLIC_KEY||'configure-me';
if(!window.supabase?.createClient)throw new Error('Supabase 客户端未加载');
const client=window.supabase.createClient(projectUrl,publishableKey,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});
const fail=(error,message='数据库请求失败')=>{if(error)throw new Error(error.message||message)};
async function requireSession(){if(!(await client.auth.getSession()).data.session)throw Error('请先登录独立数据库');return true}
const cachePrefix='maidaguo_coffee_db_cache_v1_';
function cacheKey(table){return cachePrefix+table}
function readCache(table){try{const value=JSON.parse(localStorage.getItem(cacheKey(table))||'null');return value&&Array.isArray(value.rows)?value:null}catch{return null}}
function writeCache(table,signature,rows){try{localStorage.setItem(cacheKey(table),JSON.stringify({signature,rows,savedAt:Date.now()}))}catch{}}
function invalidate(table){try{localStorage.removeItem(cacheKey(table))}catch{}}
async function tableSignature(table){const{data,error,count}=await client.from(table).select('updated_at',{count:'exact'}).order('updated_at',{ascending:false}).limit(1);fail(error);return`${count||0}|${data?.[0]?.updated_at||''}`}
async function listAll(table,order='created_at',ascending=true){await requireSession();const cached=readCache(table);let signature;try{signature=await tableSignature(table);if(cached?.signature===signature)return cached.rows}catch(error){if(cached)return cached.rows;throw error}const out=[];for(let from=0;;from+=1000){const{data,error}=await client.from(table).select('*').order(order,{ascending}).range(from,from+999);fail(error);out.push(...(data||[]));if(!data||data.length<1000)break}writeCache(table,signature,out);return out}
const expenseFromDb=x=>({id:x.id,date:x.paid_on,month:String(x.paid_on).slice(0,7),type:x.primary_type,secondaryType:x.secondary_type||'',tertiaryType:x.tertiary_type||'',store:x.store_name,channel:x.channel,buyer:x.buyer,item:x.item_name,amount:Number(x.amount||0),source:x.source_name||'',details:Array.isArray(x.details)?x.details:[]});
const expenseToDb=x=>({id:String(x.id),paid_on:x.date,primary_type:x.type||'未分类',secondary_type:x.secondaryType||'',tertiary_type:x.tertiaryType||'',store_name:x.store||'未注明',channel:x.channel||'未注明',buyer:x.buyer||'未注明',item_name:x.item||'未注明',amount:Number(x.amount||0),source_name:x.source||'',details:Array.isArray(x.details)?x.details:[],updated_at:new Date().toISOString()});
async function listExpenses(){return(await listAll('coffee_expenses','paid_on',true)).map(expenseFromDb)}
async function upsertExpenses(records){await requireSession();const payload=records.map(expenseToDb);for(let i=0;i<payload.length;i+=400){const{error}=await client.from('coffee_expenses').upsert(payload.slice(i,i+400),{onConflict:'id'});fail(error,'支出数据保存失败')}invalidate('coffee_expenses')}
async function saveExpense(record){await upsertExpenses([record]);return record}
async function removeExpense(id){await requireSession();const{error}=await client.from('coffee_expenses').delete().eq('id',String(id));fail(error,'支出记录删除失败');invalidate('coffee_expenses')}
async function replaceExpenses(records){await requireSession();const{error}=await client.from('coffee_expenses').delete().gte('paid_on','1900-01-01');fail(error,'原支出数据清理失败');invalidate('coffee_expenses');await upsertExpenses(records);return records}
async function listTypes(){const rows=await listAll('coffee_expense_types','sort_order',true),roots=rows.filter(x=>x.level===1),seconds=rows.filter(x=>x.level===2),thirds=rows.filter(x=>x.level===3);return roots.map(root=>({name:root.name,children:seconds.filter(x=>x.parent_id===root.id).map(second=>({name:second.name,children:thirds.filter(x=>x.parent_id===second.id).map(x=>({name:x.name,keywords:Array.isArray(x.keywords)?x.keywords:[]}))}))}))}
async function replaceTypes(tree){await requireSession();const{error}=await client.rpc('replace_coffee_expense_types',{p_tree:tree});fail(error,'支出类型保存失败');invalidate('coffee_expense_types');return tree}
const materialFromDb=x=>({id:x.id,name:x.name,unit:x.unit,cost:Number(x.unit_cost||0),updatedAt:x.updated_at});
const materialToDb=x=>({id:String(x.id),name:x.name,unit:x.unit,unit_cost:Number(x.cost||0),updated_at:new Date().toISOString()});
async function listMaterials(){return(await listAll('coffee_materials','created_at',true)).map(materialFromDb)}
async function upsertMaterials(items){await requireSession();if(!items.length)return;const{error}=await client.from('coffee_materials').upsert(items.map(materialToDb),{onConflict:'id'});fail(error,'材料保存失败');invalidate('coffee_materials')}
async function removeMaterial(id){await requireSession();const{error}=await client.from('coffee_materials').delete().eq('id',id);fail(error,'材料删除失败');invalidate('coffee_materials')}
const productFromDb=x=>({id:x.id,name:x.name,group:x.group_name,price:Number(x.regular_price||0),cost:Number(x.cost_price||0),recipes:Array.isArray(x.recipes)?x.recipes:[],updatedAt:x.updated_at});
const productToDb=x=>({id:String(x.id),name:x.name,group_name:x.group||'',regular_price:Number(x.price||0),cost_price:Number(x.cost||0),recipes:Array.isArray(x.recipes)?x.recipes:[],updated_at:new Date().toISOString()});
async function listProducts(){return(await listAll('coffee_products','created_at',true)).map(productFromDb)}
async function upsertProducts(items){await requireSession();if(!items.length)return;const{error}=await client.from('coffee_products').upsert(items.map(productToDb),{onConflict:'id'});fail(error,'单品保存失败');invalidate('coffee_products')}
async function removeProduct(id){await requireSession();const{error}=await client.from('coffee_products').delete().eq('id',id);fail(error,'单品删除失败');invalidate('coffee_products')}
const saleFromDb=x=>({id:x.id,month:x.sales_month,productName:x.product_name,spec:x.specification||'',salesUnit:x.store_name,category:x.category||'',salesQuantity:Number(x.sales_quantity||0),salesAmount:Number(x.sales_amount||0),returnQuantity:Number(x.return_quantity||0),refundAmount:Number(x.refund_amount||0),netSalesQuantity:Number(x.net_sales_quantity||0),netSalesAmount:Number(x.net_sales_amount||0)});
async function listSales(){return(await listAll('coffee_sales_records','sales_month',true)).map(saleFromDb)}
async function replaceSales(records){await requireSession();const{data,error}=await client.rpc('replace_coffee_sales_records',{p_records:records});fail(error,'销量数据保存失败');invalidate('coffee_sales_records');return data}
document.addEventListener('DOMContentLoaded',()=>{
 const nav=document.querySelector('.sidebar');if(!nav)return;
 const links=[
  ['./','⌂　工作台'],['daily-stock.html','每日出入库'],['stock-analysis.html','每日出入库'],['inventory.html','库存与成本'],['cost-management.html','单品成本'],['purchase-analysis.html','采购管理'],
  ['sales-analysis.html','商品销量分析'],['coupon-analysis.html','优惠券及消费分析'],
  ['order-analysis.html','课消/吧消分析'],['recharge-analysis.html','充值数据分析'],
  ['coffee-card-analysis.html','咖啡卡分析'],['bar-marketing-analysis.html','吧台店庆营销分析'],
  ['staff.html','员工列表'],['permissions.html','权限管理']
 ];
 const pending=nav.querySelector('[data-pending]');
 for(const [href,label] of links){
  if(nav.querySelector(`a[href="${href}"]`))continue;
  const a=document.createElement('a');a.className='nav-link';a.href=href;a.textContent=label;
  pending?nav.insertBefore(a,pending):nav.appendChild(a);
 }
 document.querySelectorAll('a[href="order-analysis.html"]').forEach(link=>{link.innerHTML=link.innerHTML.replace('订单消费分析','课消/吧消分析')});
});
if(!window.COFFEE_URL)return;window.CoffeeDB={client,requireSession,listExpenses,upsertExpenses,saveExpense,removeExpense,replaceExpenses,listTypes,replaceTypes,listMaterials,upsertMaterials,removeMaterial,listProducts,upsertProducts,removeProduct,listSales,replaceSales};
})();
