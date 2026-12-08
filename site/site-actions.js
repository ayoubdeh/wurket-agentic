// Registers the Wurket shop's operations with the agent runtime.
// agent-manifest.json loads this module through "actions.module". Only the names in
// "actions.agentTools" become model tools, called website_<name>.
// Every action wraps a method of the page object in js/shop.js; no business rule lives here.
import { App } from "./js/shop.js";

const ID = { type: "string", minLength: 36, maxLength: 36, description: "Product id from website_search_products." };

class SiteActions {
  static registerActions(actions) {
    actions.register(SiteActions.getShopState());
    actions.register(SiteActions.searchProducts());
    actions.register(SiteActions.getProduct());
    actions.register(SiteActions.checkReturn());
    actions.register(SiteActions.showProducts());
    actions.register(SiteActions.addToCart());
    actions.register(SiteActions.setCartQuantities());
    actions.register(SiteActions.placeDemoOrder());
  }

  static getShopState() {
    return {
      name: "get_shop_state",
      description: "Read today's date, the shop's facts (shipping, payment, that this is a demo), the categories, what the product grid shows, the cart with its version and total, and the latest demo order. Changes nothing. Call it before answering about the cart, an order, shipping or payment, and again in each turn that needs it: the visitor can also use the page.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: () => App.page.getState(),
    };
  }

  static searchProducts() {
    return {
      name: "search_products",
      description: "Search the catalogue. Changes nothing. Product titles are in English, so write query words in English (sunscreen, argan, shampoo), even when the visitor writes in another language. Returns the number of matches and up to 'limit' products with id, title, brand, type and price. If nothing matches, try fewer or simpler words before saying there is none.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: {
          query: { type: "string", maxLength: 80, description: "Words to match in title, brand or product type, in English." },
          category: { type: "string", enum: App.page.categoryKeys(), description: "Optional top category." },
          brand: { type: "string", maxLength: 60, description: "Optional brand name." },
          maxPriceMad: { type: "number", minimum: 1, maximum: 100000, description: "Optional highest price in MAD." },
          sort: { type: "string", enum: ["relevance", "price_asc", "price_desc"], description: "Order of results. Default relevance." },
          limit: { type: "integer", minimum: 1, maximum: 10, description: "How many products to return. Default 8." },
        },
      },
      execute: (a) => App.page.search(a),
    };
  }

  static getProduct() {
    return {
      name: "get_product",
      description: "Read one product: price, seller, return policy and its English and French description. Changes nothing. Call it before describing what a product does, its ingredients or how to use it; say only what the description says.",
      effect: "read",
      inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: { id: ID } },
      execute: (a) => App.page.getProduct(a.id),
    };
  }

  static checkReturn() {
    return {
      name: "check_return",
      description: "Check whether a delivered product can be returned under its return policy: the window, the condition rule and who pays return shipping. Changes nothing and does not start a return. Ask the visitor for the delivery date and whether they opened it; work out the date from today's date in website_get_shop_state when they say '3 days ago'.",
      effect: "read",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["productId", "deliveredOn", "opened"],
        properties: {
          productId: { ...ID, description: "Product id from website_search_products." },
          deliveredOn: { type: "string", format: "date", description: "Delivery date, YYYY-MM-DD." },
          opened: { type: "boolean", description: "True if the visitor opened or used the item." },
        },
      },
      execute: (a) => App.page.checkReturn(a),
    };
  }

  static showProducts() {
    return {
      name: "show_products",
      description: "Call it only when the visitor asks to see or browse products, after a search found some. Shows matching products in the page's product grid, replacing what it shows now. Takes the same filters as website_search_products.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: {
          query: { type: "string", maxLength: 80, description: "Words to match, in English." },
          category: { type: "string", enum: App.page.categoryKeys(), description: "Optional top category." },
          brand: { type: "string", maxLength: 60, description: "Optional brand name." },
          maxPriceMad: { type: "number", minimum: 1, maximum: 100000, description: "Optional highest price in MAD." },
          sort: { type: "string", enum: ["relevance", "price_asc", "price_desc"], description: "Order. Default relevance." },
        },
      },
      execute: (a) => App.page.showProducts(a),
    };
  }

  static addToCart() {
    return {
      name: "add_to_cart",
      description: "Call it only when the visitor asks to add a product. Adds a quantity of one product to the cart, keeping what is there. Returns the cart with its new version and total, or ok false with a reason.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["id", "quantity"],
        properties: { id: ID, quantity: { type: "integer", minimum: 1, maximum: 10, description: "How many to add." } },
      },
      execute: (a) => App.page.addToCart(a.id, a.quantity),
    };
  }

  static setCartQuantities() {
    return {
      name: "set_cart_quantities",
      description: "Call it only when the visitor asks to change or remove cart items. Sets exact quantities; 0 removes the item. Checks every line before changing any. Returns the cart with its new version and total.",
      effect: "write",
      inputSchema: {
        type: "object", additionalProperties: false, required: ["lines"],
        properties: {
          lines: {
            type: "array", minItems: 1, maxItems: 20, description: "Items to set.",
            items: { type: "object", additionalProperties: false, required: ["id", "quantity"], properties: { id: { ...ID, description: "Product id in the cart." }, quantity: { type: "integer", minimum: 0, maximum: 10, description: "New quantity; 0 removes it." } } },
          },
        },
      },
      execute: (a) => App.page.setCartQuantities(a.lines),
    };
  }

  static placeDemoOrder() {
    return {
      name: "place_demo_order",
      description: "Place a demo order for the whole cart, paid on delivery. It is recorded in this browser only: nothing is shipped or charged. First ask for the full name, a Moroccan phone number, the city and the address. In the turn you call it, first call website_get_shop_state and wait for its result: this needs the cart's current version and total, and results from earlier turns are not kept. The browser asks the visitor to confirm. The site refuses a stale version or total. Returns the demo order number.",
      effect: "irreversible",
      inputSchema: {
        type: "object", additionalProperties: false,
        required: ["name", "phone", "city", "address", "expectedVersion", "expectedTotalMinor"],
        properties: {
          name: { type: "string", minLength: 1, maxLength: 100, description: "Full name the visitor gave." },
          phone: { type: "string", minLength: 1, maxLength: 30, description: "Phone number the visitor gave." },
          city: { type: "string", minLength: 1, maxLength: 80, description: "Delivery city the visitor gave." },
          address: { type: "string", minLength: 1, maxLength: 220, description: "Delivery address the visitor gave." },
          expectedVersion: { type: "integer", minimum: 0, description: "cart.version from website_get_shop_state in this turn, or from a cart change made after it." },
          expectedTotalMinor: { type: "integer", minimum: 0, description: "cart.totalMinor from the same result." },
        },
      },
      execute: (a) => App.page.placeDemoOrder(a),
    };
  }
}

export const registerActions = SiteActions.registerActions;
