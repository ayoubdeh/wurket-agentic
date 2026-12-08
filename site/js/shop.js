// Wurket agentic shop: page logic.
// One page object (App.page) owns the catalogue, the filters, the cart and the demo orders.
// The page's own buttons and the assistant's site actions call the same methods, so both
// follow one set of rules. Operations refuse bad input by returning {ok: false, reason, field}
// and change nothing; they throw only on unexpected failures.

const DATA_URL = new URL("../data/catalog.json", import.meta.url);
const DETAILS_URL = new URL("../data/details.json", import.meta.url);
const ORDERS_KEY = "wurket-agentic-demo-orders";
const MAX_PER_ITEM = 10;
const PAGE_SIZE = 24;

/** Return policies, worded as in the Wurket app (lib/shared/components/return_policy.dart). */
export const RETURN_POLICIES = {
  free_7: { title: "Free returns (7 days)", rule: "Only if sealed/unopened; seller covers return shipping within 7 days.", days: 7, sealedOnly: true, refund: true, returnShipping: "paid by the seller" },
  buyer_pays_14: { title: "Buyer-paid returns (14 days)", rule: "Refund; buyer pays return shipping within 14 days.", days: 14, sealedOnly: false, refund: true, returnShipping: "paid by the buyer" },
  exchange_7: { title: "Exchange only (7 days)", rule: "Exchange for size/color within 7 days.", days: 7, sealedOnly: false, refund: false, returnShipping: "not stated" },
  final_sale: { title: "Final sale", rule: "No returns or exchanges.", days: 0, sealedOnly: false, refund: false, returnShipping: "not applicable" },
};

const pad = (n) => String(n).padStart(2, "0");
const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const longDay = (d) => d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });
const fold = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
export const formatMad = (minor) => `${(minor / 100).toFixed(2)} MAD`;

/** Load a JSON file next to this module, over http in a browser or from disk under Node tests. */
export async function loadJson(url) {
  if (url.protocol === "file:") {
    const { readFile } = await import("node:fs/promises");
    return JSON.parse(await readFile(url, "utf8"));
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url.pathname}: ${res.status}`);
  return res.json();
}

/** Parse "YYYY-MM-DD" as a local calendar day, or return null. */
function parseDay(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ""));
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

/** Days from a to b, counted in calendar days. */
const dayDiff = (a, b) => Math.round((new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);

export class Shop {
  constructor(data, doc) {
    this.doc = doc;
    this.data = data;
    this.products = data.products;
    this.byId = new Map(this.products.map((p) => [p.id, p]));
    this.categoryLabels = new Map();
    for (const c of data.categories) {
      this.categoryLabels.set(c.key, c.label);
      for (const s of c.subcategories) this.categoryLabels.set(s.key, s.label);
    }
    this.index = new Map(this.products.map((p) => [p.id, fold(`${p.title} ${p.brand} ${this.label(p.category)} ${this.label(p.subcategory)}`)]));
    this.filters = { query: "", category: "", brand: "", maxPriceMad: null, sort: "relevance" };
    this.shown = PAGE_SIZE;
    this.cart = new Map();
    this.version = 0;
    this.orders = this.loadOrders();
    this.details = null;
  }

  label(key) { return this.categoryLabels.get(key) || key; }
  categoryKeys() { return this.data.categories.map((c) => c.key); }
  today() { return new Date(); }

  // ---------- reads ----------

  /** Search the catalogue. Changes nothing. */
  search({ query = "", category = "", brand = "", maxPriceMad = null, minPriceMad = null, sort = "relevance", limit = 8 } = {}) {
    if (category && !this.categoryLabels.has(category)) return { ok: false, reason: `Unknown category "${category}".`, field: "category" };
    const words = fold(query).split(/[^a-z0-9+]+/).filter((w) => w.length > 1);
    const b = fold(brand).trim();
    let hits = [];
    for (const p of this.products) {
      if (category && p.category !== category && p.subcategory !== category) continue;
      if (b && !fold(p.brand).includes(b)) continue;
      if (maxPriceMad != null && p.priceMinor > maxPriceMad * 100) continue;
      if (minPriceMad != null && p.priceMinor < minPriceMad * 100) continue;
      const text = this.index.get(p.id);
      let score = 0;
      if (words.length) {
        const matched = words.filter((w) => text.includes(w));
        if (matched.length < words.length) continue;
        score = matched.reduce((s, w) => s + (fold(p.title).includes(w) ? 2 : 1), 0);
      }
      hits.push({ p, score });
    }
    if (sort === "price_asc") hits.sort((x, y) => x.p.priceMinor - y.p.priceMinor);
    else if (sort === "price_desc") hits.sort((x, y) => y.p.priceMinor - x.p.priceMinor);
    else hits.sort((x, y) => y.score - x.score || x.p.priceMinor - y.p.priceMinor);
    return { ok: true, total: hits.length, results: hits.slice(0, limit).map(({ p }) => this.summary(p)) };
  }

  summary(p) {
    return { id: p.id, title: p.title, brand: p.brand, category: this.label(p.category), type: this.label(p.subcategory), price: formatMad(p.priceMinor), priceMinor: p.priceMinor, returnPolicy: RETURN_POLICIES[p.returnPolicy]?.title || p.returnPolicy };
  }

  async loadDetails() {
    if (!this.details) {
      this.details = await loadJson(DETAILS_URL);
    }
    return this.details;
  }

  /** One product with its description and return policy. Changes nothing. */
  async getProduct(id) {
    const p = this.byId.get(id);
    if (!p) return { ok: false, reason: "No product with this id. Search first and use an id from the results.", field: "id" };
    const d = (await this.loadDetails())[id] || {};
    const policy = RETURN_POLICIES[p.returnPolicy];
    return { ok: true, product: { ...this.summary(p), soldBy: p.store, descriptionEnglish: d.en || "", descriptionFrench: d.fr || "", returnPolicy: policy ? `${policy.title}: ${policy.rule}` : p.returnPolicy, inCart: this.cart.get(id) || 0 } };
  }

  pageFacts() {
    const text = (sel) => this.doc.querySelector(sel)?.textContent.trim() || "";
    return { about: text("#fact-about"), shipping: text("#fact-shipping"), payment: text("#fact-payment"), demo: text("#fact-demo"), catalogue: text("#fact-catalogue") };
  }

  cartView() {
    const lines = [...this.cart].map(([id, quantity]) => {
      const p = this.byId.get(id);
      return { id, title: p.title, brand: p.brand, quantity, unitPrice: formatMad(p.priceMinor), lineTotal: formatMad(p.priceMinor * quantity) };
    });
    const totalMinor = this.cartTotalMinor();
    return { version: this.version, items: lines, itemCount: lines.reduce((s, l) => s + l.quantity, 0), shipping: "Free", total: formatMad(totalMinor), totalMinor };
  }

  cartTotalMinor() {
    let t = 0;
    for (const [id, q] of this.cart) t += this.byId.get(id).priceMinor * q;
    return t;
  }

  /** Page facts, categories, filters, cart and latest demo order. Changes nothing. */
  getState() {
    const now = this.today();
    const latest = this.orders[0] || null;
    return {
      today: isoDay(now), todayLong: longDay(now),
      facts: this.pageFacts(),
      categories: this.data.categories.map((c) => ({ key: c.key, label: c.label, products: c.count })),
      productsInCatalogue: this.products.length,
      pageShows: { ...this.filters, results: this.filtered().length },
      cart: this.cartView(),
      latestDemoOrder: latest && { number: latest.number, placedOn: latest.placedOn, items: latest.items, total: latest.total, payment: latest.payment, city: latest.city, status: latest.status },
    };
  }

  /** Check a return against the product's policy. Changes nothing. */
  checkReturn({ productId, deliveredOn, opened }) {
    const p = this.byId.get(productId);
    if (!p) return { ok: false, reason: "No product with this id. Search first and use an id from the results.", field: "productId" };
    const delivered = parseDay(deliveredOn);
    if (!delivered) return { ok: false, reason: "Give the delivery date as YYYY-MM-DD.", field: "deliveredOn" };
    const now = this.today();
    const since = dayDiff(delivered, now);
    if (since < 0) return { ok: false, reason: "The delivery date is in the future.", field: "deliveredOn" };
    if (typeof opened !== "boolean") return { ok: false, reason: "Say whether the item was opened.", field: "opened" };
    const policy = RETURN_POLICIES[p.returnPolicy];
    if (!policy) return { ok: false, reason: "This product has no known return policy." };
    const end = new Date(delivered.getFullYear(), delivered.getMonth(), delivered.getDate() + policy.days);
    const daysLeft = dayDiff(now, end);
    const checks = [];
    if (policy.days === 0) checks.push({ check: "Policy", pass: false, detail: policy.rule });
    else checks.push({ check: "Return window", pass: daysLeft >= 0, detail: `Delivered ${since} day(s) ago; the ${policy.days}-day window ${daysLeft >= 0 ? `ends on ${isoDay(end)} (${daysLeft} day(s) left)` : `ended on ${isoDay(end)}`}.` });
    if (policy.sealedOnly) checks.push({ check: "Condition", pass: !opened, detail: opened ? "Opened items can't be returned under this policy." : "Sealed and unopened." });
    const eligible = checks.every((c) => c.pass);
    return {
      ok: true, product: this.summary(p), policy: `${policy.title}: ${policy.rule}`, eligible,
      outcome: eligible ? (policy.refund ? "Can be returned for a refund" : "Can be exchanged") : "Can't be returned under this policy",
      returnShipping: eligible ? policy.returnShipping : null,
      windowEndsOn: policy.days ? isoDay(end) : null, daysLeft: policy.days ? Math.max(daysLeft, 0) : null, checks,
      note: "This check applies the product's standard return policy. It does not start a return: returns are requested in the Wurket app.",
    };
  }

  // ---------- writes ----------

  filtered() {
    const r = this.search({ ...this.filters, limit: this.products.length });
    return r.ok ? r.results : [];
  }

  /** Show matching products on the page (replaces the visible filters). */
  showProducts({ query = "", category = "", brand = "", maxPriceMad = null, sort = "relevance" } = {}) {
    const check = this.search({ query, category, brand, maxPriceMad, sort, limit: 1 });
    if (!check.ok) return check;
    this.filters = { query, category, brand, maxPriceMad, sort };
    this.shown = PAGE_SIZE;
    this.render();
    return { ok: true, shownOnPage: check.total, filters: this.filters };
  }

  addToCart(id, quantity) {
    const p = this.byId.get(id);
    if (!p) return { ok: false, reason: "No product with this id. Search first and use an id from the results.", field: "id" };
    if (!Number.isInteger(quantity) || quantity < 1) return { ok: false, reason: "Quantity must be at least 1.", field: "quantity" };
    const next = (this.cart.get(id) || 0) + quantity;
    if (next > MAX_PER_ITEM) return { ok: false, reason: `This demo allows at most ${MAX_PER_ITEM} of one product per order (the cart already has ${this.cart.get(id) || 0}).`, field: "quantity" };
    this.cart.set(id, next);
    this.version++;
    this.saveCart();
    this.render();
    return { ok: true, cart: this.cartView() };
  }

  setCartQuantities(lines) {
    for (const l of lines) {
      if (!this.byId.has(l.id)) return { ok: false, reason: `No product with id ${l.id}.`, field: "id" };
      if (!Number.isInteger(l.quantity) || l.quantity < 0 || l.quantity > MAX_PER_ITEM) return { ok: false, reason: `Quantities go from 0 (remove) to ${MAX_PER_ITEM}.`, field: "quantity" };
    }
    for (const l of lines) {
      if (l.quantity === 0) this.cart.delete(l.id); else this.cart.set(l.id, l.quantity);
    }
    this.version++;
    this.saveCart();
    this.render();
    return { ok: true, cart: this.cartView() };
  }

  /** Read-only check for a demo order. Returns what the order would contain. */
  checkOrder({ name, phone, city, address, expectedVersion, expectedTotalMinor }) {
    const n = String(name ?? "").trim(), c = String(city ?? "").trim(), a = String(address ?? "").trim();
    const digits = String(phone ?? "").replace(/[\s.-]/g, "");
    if (this.cart.size === 0) return { ok: false, reason: "The cart is empty." };
    if (expectedVersion !== this.version) return { ok: false, reason: "The cart changed since it was last read. Read it again and confirm the new total with the visitor.", field: "expectedVersion" };
    if (expectedTotalMinor !== this.cartTotalMinor()) return { ok: false, reason: `The total is now ${formatMad(this.cartTotalMinor())}. Confirm it with the visitor.`, field: "expectedTotalMinor" };
    if (n.length < 2 || n.length > 80) return { ok: false, reason: "Give the full name for delivery (2 to 80 characters).", field: "name" };
    if (!/^(\+212|0)[5-7]\d{8}$/.test(digits)) return { ok: false, reason: "Give a Moroccan phone number, such as 06 12 34 56 78 or +212 6 12 34 56 78.", field: "phone" };
    if (c.length < 2 || c.length > 60) return { ok: false, reason: "Give the delivery city.", field: "city" };
    if (a.length < 5 || a.length > 200) return { ok: false, reason: "Give the delivery address (5 to 200 characters).", field: "address" };
    const view = this.cartView();
    return { ok: true, name: n, phone: digits, city: c, address: a, items: view.items, total: view.total, totalMinor: view.totalMinor, payment: "Pay on delivery (cash)", shipping: "Free" };
  }

  placeDemoOrder(details) {
    const check = this.checkOrder(details);
    if (!check.ok) return check;
    const now = this.today();
    const order = {
      number: `DEMO-${String(Math.floor(100000 + Math.random() * 900000))}`,
      placedOn: isoDay(now), items: check.items.map(({ title, quantity, lineTotal }) => ({ title, quantity, lineTotal })),
      total: check.total, payment: check.payment, shipping: check.shipping, city: check.city,
      status: "Demo order recorded in this browser only. Nothing will be shipped or charged.",
    };
    this.orders.unshift(order);
    this.orders = this.orders.slice(0, 5);
    try { localStorage.setItem(ORDERS_KEY, JSON.stringify(this.orders)); } catch { /* private mode or tests */ }
    this.cart.clear();
    this.version++;
    this.saveCart();
    this.render();
    return { ok: true, order };
  }

  loadOrders() {
    try { return JSON.parse(localStorage.getItem(ORDERS_KEY) || "[]"); } catch { return []; }
  }

  saveCart() {
    try { localStorage.setItem("wurket-agentic-cart", JSON.stringify([...this.cart])); } catch { /* private mode */ }
  }

  restoreCart() {
    try {
      for (const [id, q] of JSON.parse(localStorage.getItem("wurket-agentic-cart") || "[]")) {
        if (this.byId.has(id) && Number.isInteger(q) && q > 0 && q <= MAX_PER_ITEM) this.cart.set(id, q);
      }
    } catch { /* ignore */ }
  }

  // ---------- rendering ----------

  render() {
    if (!this.doc.querySelector) return;
    this.renderFilters();
    this.renderGrid();
    this.renderCart();
    this.renderOrder();
  }

  el(tag, cls, text) {
    const e = this.doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  renderFilters() {
    const f = this.filters;
    const q = this.doc.querySelector("#search-query"); if (q && q !== this.doc.activeElement) q.value = f.query;
    const c = this.doc.querySelector("#search-category"); if (c) c.value = f.category;
    const m = this.doc.querySelector("#search-max"); if (m && m !== this.doc.activeElement) m.value = f.maxPriceMad ?? "";
    const s = this.doc.querySelector("#search-sort"); if (s) s.value = f.sort;
  }

  renderGrid() {
    const grid = this.doc.querySelector("#grid");
    if (!grid) return;
    const all = this.filtered();
    const bits = [];
    if (this.filters.query) bits.push(`“${this.filters.query}”`);
    if (this.filters.category) bits.push(this.label(this.filters.category));
    if (this.filters.brand) bits.push(this.filters.brand);
    if (this.filters.maxPriceMad != null) bits.push(`up to ${this.filters.maxPriceMad} MAD`);
    this.doc.querySelector("#result-count").textContent = `${all.length} product${all.length === 1 ? "" : "s"}${bits.length ? " · " + bits.join(" · ") : ""}`;
    grid.replaceChildren(...all.slice(0, this.shown).map((s) => this.card(this.byId.get(s.id))));
    const more = this.doc.querySelector("#show-more");
    if (more) more.hidden = all.length <= this.shown;
  }

  card(p) {
    const li = this.el("li", "card");
    const img = this.el("img"); img.src = this.data.imageBase + p.image; img.alt = ""; img.loading = "lazy";
    const open = this.el("button", "card-open"); open.type = "button"; open.dataset.id = p.id;
    open.append(img, this.el("span", "card-brand", p.brand), this.el("span", "card-title", p.title));
    const price = this.el("span", "card-price", formatMad(p.priceMinor));
    const add = this.el("button", "card-add", this.cart.get(p.id) ? `In cart (${this.cart.get(p.id)}) · Add` : "Add to cart");
    add.type = "button"; add.dataset.add = p.id;
    li.append(open, price, add);
    return li;
  }

  renderCart() {
    const list = this.doc.querySelector("#cart-items");
    if (!list) return;
    const view = this.cartView();
    list.replaceChildren(...view.items.map((l) => {
      const li = this.el("li", "cart-line");
      const minus = this.el("button", "qty", "−"); minus.type = "button"; minus.dataset.qty = l.id; minus.dataset.delta = "-1"; minus.setAttribute("aria-label", `One less ${l.title}`);
      const plus = this.el("button", "qty", "+"); plus.type = "button"; plus.dataset.qty = l.id; plus.dataset.delta = "1"; plus.setAttribute("aria-label", `One more ${l.title}`);
      li.append(this.el("span", "cart-title", l.title), minus, this.el("span", "cart-qty", String(l.quantity)), plus, this.el("span", "cart-total", l.lineTotal));
      return li;
    }));
    this.doc.querySelector("#cart-empty").hidden = view.items.length > 0;
    this.doc.querySelector("#cart-summary").textContent = view.items.length ? `${view.itemCount} item${view.itemCount === 1 ? "" : "s"} · Shipping free · Total ${view.total}` : "";
    this.doc.querySelector("#checkout").hidden = view.items.length === 0;
    this.doc.querySelector("#cart-count").textContent = String(view.itemCount);
  }

  renderOrder() {
    const box = this.doc.querySelector("#latest-order");
    if (!box) return;
    const o = this.orders[0];
    box.hidden = !o;
    if (!o) return;
    this.doc.querySelector("#order-number").textContent = o.number;
    this.doc.querySelector("#order-lines").textContent = o.items.map((i) => `${i.quantity} × ${i.title}`).join(", ");
    this.doc.querySelector("#order-total").textContent = `${o.total} · ${o.payment} · ${o.city}`;
    this.doc.querySelector("#order-status").textContent = o.status;
  }

  async openProduct(id) {
    const r = await this.getProduct(id);
    if (!r.ok) return;
    const p = this.byId.get(id), d = this.details[id] || {};
    const $ = (s) => this.doc.querySelector(s);
    $("#pd-img").src = this.data.imageBase + (d.image || p.image);
    $("#pd-brand").textContent = p.brand;
    $("#pd-title").textContent = p.title;
    $("#pd-price").textContent = `${formatMad(p.priceMinor)} · Sold by ${p.store} · ${r.product.returnPolicy}`;
    $("#pd-desc").textContent = d.en || "";
    $("#pd-desc-fr").textContent = d.fr || "";
    $("#pd-add").dataset.add = id;
    $("#product-dialog").showModal();
  }
}

/** Wire the page's own controls to the page object. */
function wire(page, doc) {
  const form = doc.querySelector("#search-form");
  const cat = doc.querySelector("#search-category");
  for (const c of page.data.categories) {
    const o = doc.createElement("option"); o.value = c.key; o.textContent = `${c.label} (${c.count})`; cat.append(o);
  }
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const max = doc.querySelector("#search-max").value;
    page.showProducts({ query: doc.querySelector("#search-query").value.trim(), category: cat.value, maxPriceMad: max ? Number(max) : null, sort: doc.querySelector("#search-sort").value });
  });
  doc.querySelector("#search-reset").addEventListener("click", () => page.showProducts({}));
  doc.querySelector("#show-more").addEventListener("click", () => { page.shown += PAGE_SIZE; page.renderGrid(); });
  doc.addEventListener("click", (e) => {
    const add = e.target.closest("[data-add]");
    if (add) { page.addToCart(add.dataset.add, 1); if (add.closest("dialog")) add.closest("dialog").close(); return; }
    const open = e.target.closest(".card-open");
    if (open) { page.openProduct(open.dataset.id); return; }
    const qty = e.target.closest("[data-qty]");
    if (qty) { const id = qty.dataset.qty; page.setCartQuantities([{ id, quantity: (page.cart.get(id) || 0) + Number(qty.dataset.delta) }]); }
  });
  doc.querySelector("#pd-close").addEventListener("click", () => doc.querySelector("#product-dialog").close());
  const checkout = doc.querySelector("#checkout");
  checkout.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = (n) => doc.querySelector(`#co-${n}`).value;
    const r = page.placeDemoOrder({ name: v("name"), phone: v("phone"), city: v("city"), address: v("address"), expectedVersion: page.version, expectedTotalMinor: page.cartTotalMinor() });
    const msg = doc.querySelector("#checkout-error");
    msg.textContent = r.ok ? "" : r.reason;
    if (r.ok) for (const n of ["name", "phone", "city", "address"]) doc.querySelector(`#co-${n}`).value = "";
  });
  const ret = doc.querySelector("#return-form");
  const retProduct = doc.querySelector("#return-product");
  ret.addEventListener("submit", (e) => {
    e.preventDefault();
    const out = doc.querySelector("#return-result");
    const hit = page.search({ query: retProduct.value, limit: 1 });
    if (!hit.ok || !hit.total) { out.textContent = "No product matches that name."; return; }
    const r = page.checkReturn({ productId: hit.results[0].id, deliveredOn: doc.querySelector("#return-delivered").value, opened: doc.querySelector("#return-opened").checked });
    out.textContent = r.ok ? `${r.product.title}: ${r.outcome}. ${r.checks.map((c) => c.detail).join(" ")}${r.returnShipping ? ` Return shipping ${r.returnShipping}.` : ""}` : r.reason;
  });
  doc.querySelector("#return-delivered").max = isoDay(new Date());
}

/** The page object, shared by the page, site.js and site-actions.js. */
export class App {
  static page = null;
  static async start() {
    App.page = new Shop(await loadJson(DATA_URL), document);
    App.page.restoreCart();
    wire(App.page, document);
    App.page.render();
    document.querySelector("#snapshot-date").textContent = App.page.data.snapshotDate;
    return App.page;
  }
}

// Start only on the shop page. The action bridge imports this module in a frame with no page.
if (typeof document !== "undefined" && document.querySelector("#grid")) await App.start();
