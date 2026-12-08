// Snapshot Wurket's public catalogue (anon key, same reads as the app) into ../data/catalog.raw.json
import fs from 'fs';
const e = JSON.parse(fs.readFileSync('C:/Users/ADS/wurket/env.prod.json', 'utf8'));
const H = { apikey: e.SUPABASE_ANON_KEY, Authorization: `Bearer ${e.SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' };
const get = async (p) => { const r = await fetch(`${e.SUPABASE_URL}/rest/v1/${p}`, { headers: H }); if (!r.ok) throw new Error(r.status + ' ' + await r.text()); return r.json(); };
const rows = [];
for (let off = 0; ; off += 1000) {
  const page = await get(`products?select=id,title,description,brand_name,top_category_key,subcategory_path,return_policy,primary_image_path,image_variants,variant_axes,rating_average,rating_count&status=eq.LISTED&is_active=eq.true&order=id&limit=1000&offset=${off}`);
  rows.push(...page); if (page.length < 1000) break;
}
console.log('listed products', rows.length);
const prices = {};
for (let i = 0; i < rows.length; i += 200) {
  const ids = rows.slice(i, i + 200).map(r => r.id);
  const r = await fetch(`${e.SUPABASE_URL}/rest/v1/rpc/catalog_buy_box_rows_v2`, { method: 'POST', headers: H, body: JSON.stringify({ p_product_ids: ids, p_viewer_id: null }) });
  if (!r.ok) throw new Error(r.status + ' ' + await r.text());
  for (const p of await r.json()) prices[p.product_id || p.id] = p;
}
const sample = Object.values(prices)[0];
console.log('buy box keys', Object.keys(sample || {}).join(','));
fs.mkdirSync('../data', { recursive: true });
fs.writeFileSync('../data/catalog.raw.json', JSON.stringify({ fetchedAt: new Date().toISOString(), supabaseUrl: e.SUPABASE_URL, rows, prices }, null, 0));
const cats = {}; rows.forEach(r => { const k = r.top_category_key + ' > ' + (r.subcategory_path || [])[0]; cats[k] = (cats[k] || 0) + 1; });
console.log(cats);
const pol = {}; rows.forEach(r => pol[r.return_policy] = (pol[r.return_policy] || 0) + 1); console.log(pol);
const stores = {}; Object.values(prices).forEach(p => stores[p.store_name] = (stores[p.store_name] || 0) + 1); console.log(stores);
console.log('available', Object.values(prices).filter(p => p.is_available).length, 'variants', rows.filter(r => (r.variant_axes || []).length).length);
