// The actions this site shares with other agent sites, through its action bridge.
// The build names this file in bridge/agent-manifest.json. When another site's assistant
// calls this site, the bridge loads it in a hidden frame on this site's origin, which has
// no page. Only the names in the manifest's "actions.agentTools" reach a partner's agents.
//
// All three reads return only what the public shop page shows (catalogue, prices, return
// policies), so every site may call them. Nothing here sees a visitor's cart or orders.
import { Shop, loadJson } from "../js/shop.js";

const DATA_URL = new URL("../data/catalog.json", import.meta.url);
const ID = { type: "string", minLength: 36, maxLength: 36, description: "Product id from website_search_products." };

class BridgeActions {
  /** Every site on the web: these reads return only public catalogue facts. */
  static EVERY_SITE = ["*"];

  static shop = null;

  /** A fresh shop with the catalogue and no page, as a fresh page would start. */
  static async freshShop() {
    if (!BridgeActions.shop) {
      BridgeActions.shop = new Shop(await loadJson(DATA_URL), {});
    }
    return BridgeActions.shop;
  }

  static registerActions(actions) {
    actions.register({
      name: "search_products",
      description: "Search Wurket's catalogue of beauty and health products. Changes nothing. Product titles are in English, so write query words in English. Returns the number of matches and up to 'limit' products with id, title, brand, type, price in MAD and return policy. If nothing matches, try fewer or simpler words.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object", additionalProperties: false,
        properties: {
          query: { type: "string", maxLength: 80, description: "Words to match in title, brand or product type, in English." },
          category: { type: "string", maxLength: 40, description: "Optional top category key, such as skincare, hair, makeup, fragrance, bath_and_body or oral_care." },
          brand: { type: "string", maxLength: 60, description: "Optional brand name." },
          maxPriceMad: { type: "number", minimum: 1, maximum: 100000, description: "Optional highest price in MAD." },
          sort: { type: "string", enum: ["relevance", "price_asc", "price_desc"], description: "Order of results. Default relevance." },
          limit: { type: "integer", minimum: 1, maximum: 10, description: "How many products to return. Default 8." },
        },
      },
      execute: async (a) => (await BridgeActions.freshShop()).search(a),
    });
    actions.register({
      name: "get_product",
      description: "Read one Wurket product: price, seller, return policy and its English and French description. Changes nothing.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: { type: "object", additionalProperties: false, required: ["id"], properties: { id: ID } },
      execute: async (a) => (await BridgeActions.freshShop()).getProduct(a.id),
    });
    actions.register({
      name: "check_return",
      description: "Check whether a delivered Wurket product can be returned under its return policy: the window, the condition rule and who pays return shipping. Changes nothing and does not start a return.",
      effect: "read",
      availability: "bridge",
      callerOrigins: BridgeActions.EVERY_SITE,
      inputSchema: {
        type: "object", additionalProperties: false, required: ["productId", "deliveredOn", "opened"],
        properties: {
          productId: ID,
          deliveredOn: { type: "string", format: "date", description: "Delivery date, YYYY-MM-DD." },
          opened: { type: "boolean", description: "True if the item was opened or used." },
        },
      },
      execute: async (a) => (await BridgeActions.freshShop()).checkReturn(a),
    });
  }
}

export const registerActions = BridgeActions.registerActions;
