// Turns ../data/catalog.raw.json (snapshot of Wurket's public catalogue) into the site's data files.
// Products with variants (sizes/shades) are left out of this demo.
import fs from 'fs';
const raw = JSON.parse(fs.readFileSync('../data/catalog.raw.json', 'utf8'));
const IMG = `${raw.supabaseUrl}/storage/v1/object/public/product-images/`;
const label = (k) => (k || '').replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase());
const products = [], details = {};
for (const r of raw.rows) {
  if ((r.variant_axes || []).length) continue;
  const p = raw.prices[r.id];
  if (!p || !p.is_available || !p.display_price_minor || p.currency_code !== 'MAD') continue;
  const path = r.subcategory_path || [];
  const v = (r.image_variants || {})[r.primary_image_path] || {};
  const desc = (r.description || '').trim();
  const parts = desc.split(/\n\s*\n/);
  products.push({
    id: r.id, title: r.title.trim(), brand: (r.brand_name || '').trim(),
    category: path[0] || 'other', subcategory: path[path.length - 1] || path[0] || 'other',
    priceMinor: p.display_price_minor, store: p.store_name, returnPolicy: r.return_policy,
    image: (v.w400 || r.primary_image_path).replace('products/', ''),
  });
  details[r.id] = { en: parts[0] || '', fr: parts.slice(1).join('\n\n') || '', image: (v.w800 || r.primary_image_path).replace('products/', '') };
}
const categories = {};
for (const p of products) {
  const c = categories[p.category] ||= { key: p.category, label: label(p.category), count: 0, subcategories: {} };
  c.count++; c.subcategories[p.subcategory] = { key: p.subcategory, label: label(p.subcategory) };
}
const out = { imageBase: IMG + 'products/', snapshotDate: raw.fetchedAt.slice(0, 10), currency: 'MAD', categories: Object.values(categories).sort((a, b) => b.count - a.count).map(c => ({ ...c, subcategories: Object.values(c.subcategories) })), products };
fs.writeFileSync('../site/data/catalog.json', JSON.stringify(out));
fs.writeFileSync('../site/data/details.json', JSON.stringify(details));
console.log('products', products.length, 'catalog KB', (fs.statSync('../site/data/catalog.json').size / 1024) | 0, 'details KB', (fs.statSync('../site/data/details.json').size / 1024) | 0);
console.log(out.categories.map(c => `${c.key}:${c.count}/${c.subcategories.length}`).join(' '));
const prices = products.map(p => p.priceMinor / 100).sort((a, b) => a - b); console.log('price min/median/max', prices[0], prices[prices.length >> 1], prices.at(-1));
