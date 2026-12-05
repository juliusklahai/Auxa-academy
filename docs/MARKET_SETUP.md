# Marketplace: setup

The marketplace sells MusicXML pieces one at a time, by card (Stripe) or mobile money (Monime). It's separate from Pro and Plus.

- **Buyers** can play, practice and listen to the whole piece, and download a PDF. The PDF says who it's licensed to.
- **Everyone** can hear the free preview bars.

No new accounts or keys are needed. It uses your existing Stripe and Monime setup.

## 1. Database (Supabase → SQL Editor)

Paste all of `supabase/migrations/0014_market.sql` and press **Run**. It creates:

- the listings and purchases tables
- a private storage bucket for full scores (`market`)
- a public one for previews and covers (`market-public`)

## 2. Functions (Supabase → Edge Functions)

Paste each file from `supabase/dashboard/` into the function of the same name, then press **Deploy**.

| Function | What to do |
|---|---|
| `market-checkout` | **New.** Create it with this name. Keep "Verify JWT" **on** (only signed-in people can buy). |
| `stripe-webhook` | **Update.** It now also records marketplace card payments. |
| `monime-verify` | **Update.** It now also records marketplace mobile-money payments. |

Your Stripe and Monime webhooks stay exactly as they are.


> **After any redeploy from the dashboard editor**, open the function's Settings and check "Verify JWT". Redeploying can turn it back on. It must stay **off** for `push-send`, `stripe-webhook` and `monime-verify` (they are called by the database, Stripe and Monime, which send no sign-in), and **on** for everything else.

## 3. Sell something

1. Go to **Admin → Marketplace → Upload a piece**.
2. Choose a .musicxml, .xml or .mxl file. The title, composer and number of bars fill in.
3. Fill in the details:
   - Level and instrument.
   - Free preview length (8 bars by default).
   - Card price in USD, and mobile money price in SLE.
   - A line buyers will see.
   - **Why you can sell it**, for example "Arrangement by Auxa" or "Public domain".
4. Tick **For sale now**, then **Upload and save**.

To manage it afterwards:

- **Hide** takes a piece off sale. People who bought it keep it.
- **Give** adds a piece to someone's account for free.
- **Sales** shows every purchase and the totals in each currency.

## 4. Try a purchase

Stripe test mode accepts card 4242 4242 4242 4242. After paying, you come back to **My Music → Marketplace**, where the piece shows under **Yours**.

## Good to know

- Only sell music you have the right to sell: your own arrangements, public-domain works, or licensed pieces.
- Buyers get the PDF, never the raw MusicXML file. The full score sits in private storage that only buyers and admins can read.
- In an app installed from Google Play, buying stays hidden. It needs Play Billing first, which is already on the store plan.
