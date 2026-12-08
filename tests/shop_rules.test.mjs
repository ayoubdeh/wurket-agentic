// Unit tests for the shop's own rules in js/shop.js, on the real catalogue and no page.
// Run: node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Shop, RETURN_POLICIES, formatMad } from "../js/shop.js";

const DATA = JSON.parse(await readFile(new URL("../data/catalog.json", import.meta.url), "utf8"));
const TODAY = new Date(2026, 11, 8, 15, 30);

function shop() {
  const s = new Shop(DATA, {});
  s.today = () => TODAY;
  return s;
}
const any = DATA.products.find((p) => p.returnPolicy === "free_7");

test("formatMad shows two decimals and the currency", () => {
  assert.equal(formatMad(18900), "189.00 MAD");
  assert.equal(formatMad(5), "0.05 MAD");
});

test("search needs every word, filters by price and sorts by price", () => {
  const s = shop();
  const r = s.search({ query: "sunscreen spf", limit: 10 });
  assert.ok(r.total > 0);
  for (const p of r.results) assert.match(`${p.title} ${p.brand} ${p.type}`.toLowerCase(), /sunscreen|solaire/);
  const cheap = s.search({ query: "sunscreen", maxPriceMad: 150, sort: "price_asc", limit: 10 });
  assert.ok(cheap.results.every((p) => p.priceMinor <= 15000));
  const prices = cheap.results.map((p) => p.priceMinor);
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  const desc = s.search({ category: "skincare", sort: "price_desc", limit: 5 }).results.map((p) => p.priceMinor);
  assert.deepEqual(desc, [...desc].sort((a, b) => b - a));
  assert.equal(s.search({ query: "zzzqqq" }).total, 0);
  assert.equal(s.search({ category: "nope" }).ok, false);
});

test("search ignores accents and case", () => {
  const s = shop();
  assert.equal(s.search({ query: "ARGAN" }).total, s.search({ query: "argan" }).total);
});

test("a free_7 return: day 7 is the last day, opened items are refused", () => {
  const s = shop();
  const at = (days, opened) => s.checkReturn({ productId: any.id, deliveredOn: `2026-12-${String(8 - days).padStart(2, "0")}`, opened });
  const day0 = at(0, false);
  assert.equal(day0.eligible, true);
  assert.equal(day0.daysLeft, 7);
  assert.equal(day0.windowEndsOn, "2026-12-15");
  assert.equal(day0.returnShipping, "paid by the seller");
  const day7 = at(7, false);
  assert.equal(day7.eligible, true);
  assert.equal(day7.daysLeft, 0);
  const late = s.checkReturn({ productId: any.id, deliveredOn: "2026-11-30", opened: false });
  assert.equal(late.eligible, false);
  assert.equal(late.windowEndsOn, "2026-12-07");
  assert.equal(late.returnShipping, null);
  const opened = at(2, true);
  assert.equal(opened.eligible, false);
  assert.ok(opened.checks.some((c) => c.check === "Condition" && !c.pass));
  assert.ok(opened.policy.includes(RETURN_POLICIES.free_7.rule));
});

test("return checks refuse bad input without guessing", () => {
  const s = shop();
  assert.equal(s.checkReturn({ productId: "x".repeat(36), deliveredOn: "2026-12-01", opened: false }).field, "productId");
  assert.equal(s.checkReturn({ productId: any.id, deliveredOn: "2026-12-09", opened: false }).reason, "The delivery date is in the future.");
  assert.equal(s.checkReturn({ productId: any.id, deliveredOn: "2026-02-30", opened: false }).field, "deliveredOn");
  assert.equal(s.checkReturn({ productId: any.id, deliveredOn: "8/12/2026", opened: false }).field, "deliveredOn");
});

test("the other app policies follow their own rules", () => {
  const s = shop();
  const p = { ...any, id: "y".repeat(36) };
  s.byId.set(p.id, p);
  p.returnPolicy = "buyer_pays_14";
  const b = s.checkReturn({ productId: p.id, deliveredOn: "2026-11-25", opened: true });
  assert.equal(b.eligible, true);
  assert.equal(b.returnShipping, "paid by the buyer");
  p.returnPolicy = "final_sale";
  assert.equal(s.checkReturn({ productId: p.id, deliveredOn: "2026-12-08", opened: false }).eligible, false);
});

test("cart: at most 10 of one product, and a bad line changes nothing", () => {
  const s = shop();
  const [a, b] = DATA.products;
  assert.equal(s.addToCart(a.id, 10).ok, true);
  const v = s.version;
  const refused = s.addToCart(a.id, 1);
  assert.equal(refused.ok, false);
  assert.equal(s.version, v);
  const bad = s.setCartQuantities([{ id: b.id, quantity: 3 }, { id: a.id, quantity: 11 }]);
  assert.equal(bad.ok, false);
  assert.equal(s.cart.has(b.id), false);
  assert.equal(s.cart.get(a.id), 10);
  const ok = s.setCartQuantities([{ id: b.id, quantity: 3 }, { id: a.id, quantity: 0 }]);
  assert.equal(ok.cart.totalMinor, 3 * b.priceMinor);
  assert.equal(s.cart.has(a.id), false);
});

test("demo order: each rule refuses on its own and nothing changes", () => {
  const s = shop();
  const p = DATA.products[2];
  const good = () => ({ name: "Salma Idrissi", phone: "+212 6 12 34 56 78", city: "Fès", address: "12 rue Talaa", expectedVersion: s.version, expectedTotalMinor: s.cartTotalMinor() });
  assert.equal(s.placeDemoOrder(good()).reason, "The cart is empty.");
  s.addToCart(p.id, 2);
  for (const [field, value] of [["name", "S"], ["phone", "0812345678"], ["phone", "061234567"], ["city", ""], ["address", "rue"], ["expectedVersion", s.version - 1], ["expectedTotalMinor", 1]]) {
    const r = s.placeDemoOrder({ ...good(), [field]: value });
    assert.equal(r.ok, false, `${field}=${value}`);
    assert.equal(r.field, field);
    assert.equal(s.cart.get(p.id), 2);
  }
  const r = s.placeDemoOrder(good());
  assert.equal(r.ok, true);
  assert.equal(r.order.total, formatMad(2 * p.priceMinor));
  assert.equal(r.order.placedOn, "2026-12-08");
  assert.equal(s.cart.size, 0);
});

test("get_product returns the description and policy, and refuses an unknown id", async () => {
  const s = shop();
  const r = await s.getProduct(any.id);
  assert.equal(r.ok, true);
  assert.ok(r.product.descriptionEnglish.length > 0);
  assert.equal(r.product.soldBy, any.store);
  assert.equal((await s.getProduct("z".repeat(36))).ok, false);
});
