# Wurket · agentic shop

**An open agentic website for a Moroccan beauty and health marketplace.** Shoppers ask in English, French, Arabic or Darija. The assistant finds products in Wurket's real catalogue, compares prices, fills the cart, places a demo order after the shopper confirms, and checks whether a return is possible under the product's policy. It runs in the shopper's browser, on the AI provider and key they choose. Other agent websites can call it too.

**Live site:** https://ayoubdeh.github.io/wurket-agentic/
**Network URL:** `https://ayoubdeh.github.io/wurket-agentic/wurket_shop`

Built for the [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/), following the [Worldwide Agentic Web MVP spec](https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/worldwide_agentic_web_mvp_spec.md) and its `agentify-website` skill.

## Why

Wurket is an online marketplace for beauty and health products in Morocco, built by BWCORP SARL in Fès. Moroccan shoppers write in French, Arabic, Darija or English, and before they buy they ask the same kinds of questions: what fits my budget, what does this product do, can I return it if I opened it? An assistant that answers from the shop's own data and rules, in the shopper's language, helps them decide. And when shops publish their agents on the open web, other sites, such as a beauty blog or a comparison site, can ask them directly instead of scraping pages.

## What it does

| Action (`website_*` tool) | Effect | What it does |
|---|---|---|
| `get_shop_state` | read | Today's date, shop facts (free shipping, pay on delivery, demo notice), categories, cart with version and total, latest demo order |
| `search_products` | read | Searches 1,583 products by words, category, brand and maximum price, sorted by relevance or price |
| `get_product` | read | Price, seller, return policy and the English and French description |
| `check_return` | read | Applies the product's return policy to a delivery date and condition: window, days left, who pays return shipping |
| `show_products` | write | Shows matching products in the page's grid |
| `add_to_cart`, `set_cart_quantities` | write | Changes the visible cart (at most 10 of one product) |
| `place_demo_order` | irreversible | Places a demo order, paid on delivery, after a confirmation dialog that shows the items, total and delivery details |

The network is one agent, `wurket_assistant` ([`site/wurket_shop.hocon`](site/wurket_shop.hocon)). It answers only from tool results, says plainly what the shop cannot do (real payments, tracking, coupons, delivery dates, medical advice), and replies in the shopper's language.

**Shared with other agent sites.** Through [`site/bridge/bridge-actions.js`](site/bridge/bridge-actions.js), any agent website can run this network and use three public reads: `search_products`, `get_product` and `check_return`. They return only what the public page shows. Nothing about a shopper's cart or orders is shared.

## Data and rules

- **Catalogue.** A snapshot of Wurket's public catalogue (`tools/snapshot.mjs`), with prices from the same buy-box function the Wurket app uses. Products with sizes or shades are left out of this demo.
- **Rules from the Wurket app.** Free shipping for the buyer, pay on delivery, and the app's return policies, word for word: *Free returns (7 days): only if sealed/unopened; seller covers return shipping within 7 days.*
- **Demo orders** are kept in the browser's local storage. Nothing is shipped or charged.

## Try it

Open the live site, expand **⚙ AI model settings** and connect a provider: **Connect with OpenRouter** (free model), or a free **Google AI Studio** key (we tested with `models/gemini-3.5-flash-lite`), or any OpenAI-compatible provider that allows browser calls. Then try:

- *Je cherche une crème solaire visage à moins de 200 dirhams. Qu'est-ce que vous avez ?*
- *Show me argan oil products, cheapest first, and add the cheapest one to my cart.*
- *I received a vitamin C serum 3 days ago and I opened it. Can I return it?*
- *Order what's in my cart, paid on delivery. I'm Salma Idrissi, 0612345678, 12 rue Talaa, Fès.*
- *بغيت شي شامبوان ضد تساقط الشعر بأقل من 150 درهم*

Your messages, and the page data the assistant reads, go to the LLM provider you choose. Your key is stored in this browser for this site. When you are done, select **Delete setup** under *Advanced settings (optional)* and close the tab.

## Run it locally

```shell
# from the agentic-web repository root, with this repo cloned next to it
node skills/agentify-website/scripts/serve_site.mjs ../wurket-agentic/site --port 8080
```

## Build and test

```shell
node <agentic-web>/skills/agentify-website/scripts/build_network.mjs site/wurket_shop.hocon --manifest site/agent-manifest.json --check
node --test "site/tests/*.test.mjs"
```

26 tests: the skill's integration tests (network, manifest, actions, confirmation dialog, refusals, consent card focus) and the shop's own rules (return window edges, opened items, search filters, cart limits, checkout checks).

## Files

| Path | What |
|---|---|
| `site/index.html`, `styles.css`, `js/shop.js` | The shop page and its page object (`App.page`), used by the page's buttons and by the assistant |
| `site/site-actions.js` | The 8 site actions |
| `site/site.js` | Mounts the assistant and its confirmation dialog |
| `site/wurket_shop.hocon` | The agent network (source); `wurket_shop.network.json` is built from it |
| `site/agent-manifest.json`, `links.json` | Public bundle files; `agent-mcp.json` and `.well-known/` are generated |
| `site/bridge/` | The action bridge other agent sites load, and the reads it shares |
| `site/runtime/` | The skill's browser runtime, unchanged (its own licence in `runtime/LICENSE.txt`) |
| `site/data/` | Catalogue snapshot |
| `site/tests/` | Node tests |
| `tools/` | Snapshot and data build scripts |

## Limits

- Static hosting on GitHub Pages: it cannot send the `Content-Security-Policy` header the skill recommends for `runtime/sandbox-worker.js`.
- `write` actions (search display and cart changes) run without a dialog; only the demo order asks first.
- Free model tiers have rate limits; a busy free model can answer "high demand" (HTTP 503) or "quota" (HTTP 429). Pick another model in the settings.
- The network file, including its instructions, is public.

## License

MIT for this project's code (see `LICENSE`). The runtime in `site/runtime/` keeps its own licence.
