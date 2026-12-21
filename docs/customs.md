# Customs and landed cost

Each price tier has a **shipping, duties and tariffs** amount per unit. The client pays wholesale (FOB) or wholesale plus this amount (DDP, the landed price). A tier can have the amount typed by hand, or **worked out** from its factory cost. New tiers made in Spec & pricing are set to work it out.

## How the amount is worked out

`src/customs.js`, `landedOf`:

| Part | How |
|---|---|
| Duty and tariffs | factory cost × (the duty rate (MFN) + for goods made in China: the Section 301 list rate + the extra rate on goods from China) |
| Freight | packed weight × sea freight per kg |
| Customs fees | factory cost × the customs fee rate (merchandise processing, harbour maintenance) + a per-unit share of the broker's entry fee |

The HS code, duty rate, Section 301 list rate, where it is made and the packed weight belong to the product (`product_customs`). The other rates are shared by every product (`app_settings`, key `landedRates`; defaults $3.00 a kg, 0.5% + $0.20 a unit, 12.5% extra on goods from China) and are changed under **Rates for every product** on any product's Customs card.

A product made in the US has no duty, tariffs or customs fees, only its freight.

A worked-out tier (`price_tiers.duties_auto`) is worked out again when its cost changes, when the product's customs details change, and when the shared rates change. A tier with a typed amount is never changed.

## Classifying a product

The assistant reads the product's name, type, description, materials and construction (from the configuration and the tech pack), the factory's country, and its picture (the card photo, else the tech pack's first picture, else the store photo). It proposes the HS and HTS code, the duty rate, the Section 301 list rate and the packed weight, with how sure it is and why.

- It runs by itself the first time a worked-out tier is saved on a product with no customs details, in the background. The Customs card says so meanwhile.
- **Classify again** on the Customs card asks it once more. Its answer replaces what is there.
- **Edit** (or **Enter it yourself**) sets any of it by hand.

The codes and rates are estimates. A customs broker should confirm them before they are relied on.

## Who sees it

Staff only. The client sees wholesale, the shipping, duties and tariffs amount and the landed price, never the factory cost, the HS code or the rates (from these the factory cost could be worked back). Customs details live in their own table, not on `products`, because client pages send product rows; and changing them writes no activity line, because a product's activity shows in the client's hub.

## Routes

- `PUT /v1/admin/products/:id/customs`: staff set the details (the rest are kept).
- `POST /v1/admin/products/:id/customs/classify`: the assistant classifies the product now.
- `GET` / `PUT /v1/admin/landed-rates`: the shared rates; saving works out every worked-out tier again.
- `GET /v1/admin/products/:id/sheet` carries `customs`, `customsPending`, `landedRates`, and each tier's `worked` amount.

Journey J339 covers all of it.
