if(!window.__coffeeVisitorTracking){const tracker=document.createElement('script');tracker.src='visitor-tracker.js?v=20260919a';document.head.appendChild(tracker)}
window.CoffeeStore={
key:'sunrise_coffee_products_v1',materialKey:'sunrise_coffee_materials_v1',_products:[],_materials:[],_ready:null,
readLocal(key){try{return JSON.parse(localStorage.getItem(key)||'[]')}catch{return[]}},
async init(){if(this._ready)return this._ready;this._ready=(async()=>{const db=window.CoffeeDB;await db.requireSession();let[products,materials]=await Promise.all([db.listProducts(),db.listMaterials()]);if(!products.length){const local=this.readLocal(this.key);if(local.length){await db.upsertProducts(local);products=await db.listProducts()}}if(!materials.length){const local=this.readLocal(this.materialKey);if(local.length){await db.upsertMaterials(local);materials=await db.listMaterials()}}this._products=products;this._materials=materials;return this})();return this._ready},
all(){return this._products},materials(){return this._materials},
async save(items){await window.CoffeeDB.upsertProducts(items);this._products=[...items]},
async upsert(item){await window.CoffeeDB.upsertProducts([item]);const i=this._products.findIndex(x=>x.id===item.id);i<0?this._products.unshift(item):this._products.splice(i,1,item)},
async remove(id){await window.CoffeeDB.removeProduct(id);this._products=this._products.filter(x=>x.id!==id)},
async saveMaterials(items){await window.CoffeeDB.upsertMaterials(items);this._materials=[...items]},
async upsertMaterial(item){await window.CoffeeDB.upsertMaterials([item]);const i=this._materials.findIndex(x=>x.id===item.id);i<0?this._materials.unshift(item):this._materials.splice(i,1,item)},
async removeMaterial(id){await window.CoffeeDB.removeMaterial(id);this._materials=this._materials.filter(x=>x.id!==id)},
money(n){return'¥ '+Number(n||0).toFixed(2)}
};
if(!window.__coffeeVisitorTracking){const tracker=document.createElement('script');tracker.src='visitor-tracker.js?v=20260920a';document.head.appendChild(tracker)}
