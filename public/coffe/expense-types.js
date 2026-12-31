(()=>{
const key='sunrise_coffee_expense_types_v1';
const defaults=[
{name:'餐饮食材',children:[{name:'咖啡/茶饮原料',children:['咖啡豆','茶叶','抹茶','糖浆','可可粉']},{name:'乳/植物基',children:['牛奶','牛乳','厚椰乳','燕麦奶','淡奶油','希腊奶']},{name:'水果类',children:['青柠','黄檬','橙子','西瓜','草莓','蓝莓','香蕉','雪梨','青提']},{name:'蔬菜类',children:['生菜','罗马生菜','红叶生菜','落地球','苦菊','羽衣甘蓝','黄瓜','番茄','薄荷叶','紫甘蓝']},{name:'烘焙/面点',children:['可颂','贝果','吐司','蛋糕','法包','肠仔包','葱香包']},{name:'轻食/小吃',children:['鸡翅','薯条','烤肠','盐酥鸡','意面','鱿鱼圈','鸡米花']},{name:'酱料/调味',children:['沙拉酱','蜂蜜','桂花酱','果酱','芝士片','油醋汁']}]},
{name:'餐饮包材',children:[{name:'杯子/盖',children:['冷饮杯','热饮杯','热盖','冷盖']},{name:'袋子/托',children:['单杯袋','双杯袋','杯托']},{name:'餐具/辅料',children:['吸管','叉勺','餐巾纸','防漏纸','打包盒']},{name:'标签/封口',children:['热敏纸','标签纸','封口膜']}]},
{name:'餐饮固定资产',children:[{name:'厨房电器',children:[]},{name:'其他用品',children:[]},{name:'维修/配件',children:[]}]},{name:'餐饮推广营销',children:[{name:'平台推广',children:[]},{name:'外卖跑腿',children:[]},{name:'群红包',children:[]}]},{name:'通用宣传物资',children:[{name:'餐饮物料',children:[]},{name:'课程物料',children:[]},{name:'活动物料',children:[]},{name:'通用物料',children:[]}]},{name:'通用交通运输',children:[{name:'人员交通',children:[]},{name:'货物交通',children:[]}]},{name:'通用其他物资',children:[{name:'通用其他物资',children:[]}]},{name:'通用其他支出',children:[{name:'通用其他支出',children:[]}]},{name:'其他',children:[{name:'其他',children:[]}]}];
const clone=x=>JSON.parse(JSON.stringify(x));let cache=clone(defaults),readyPromise;
async function ready(){if(readyPromise)return readyPromise;readyPromise=(async()=>{let remote=await window.CoffeeDB.listTypes();if(!remote.length){let local;try{local=JSON.parse(localStorage.getItem(key)||'null')}catch{}remote=Array.isArray(local)?local:clone(defaults);await window.CoffeeDB.replaceTypes(remote)}cache=remote;return cache})();return readyPromise}
function all(){return clone(cache)}
async function save(data){await window.CoffeeDB.replaceTypes(data);cache=clone(data);return cache}
function secondaryMap(){return Object.fromEntries(cache.map(x=>[x.name,(x.children||[]).map(y=>y.name)]))}
function tertiaryMap(){const out={};cache.forEach(x=>(x.children||[]).forEach(y=>out[y.name]=[...(y.children||[])].map(z=>typeof z==='string'?z:z.name)));return out}
function keywordEntries(primary=''){const out=[];cache.filter(x=>!primary||x.name===primary).forEach(x=>(x.children||[]).forEach(y=>(y.children||[]).forEach(z=>{const item=typeof z==='string'?{name:z,keywords:[]}:z;out.push({primary:x.name,secondary:y.name,tertiary:item.name,keywords:[item.name,...(item.keywords||[])]})})));return out}
window.CoffeeExpenseTypes={key,defaults:clone(defaults),ready,all,save,secondaryMap,tertiaryMap,keywordEntries};
})();
