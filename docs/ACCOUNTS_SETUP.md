# Accounts and payments setup

Branch: `accounts`. Nothing here is live until this branch is merged into `main`.

Without the `VITE_SUPABASE_*` variables the app runs exactly as before: no sign-in, everything unlocked.

## What it costs

- **Supabase free tier:** 500 MB database and 50k monthly users. Each user is one row (progress stored as JSON), so this covers thousands of learners.
- **Stripe and Monime:** they take a fee per payment. There is no monthly fee.

## 1. Supabase

1. Create a project at supabase.com.
2. Go to **SQL Editor**, paste in `supabase/migrations/0001_accounts.sql`, and run it. Then do the same with `supabase/migrations/0002_people.sql` (People cards and the `avatars` photo bucket) and `supabase/migrations/0003_classes.sql` (classes, members and assignments for teachers), in that order.
3. To change the admin email, edit the `insert into admin_emails` line first. That email gets the admin role on first sign-in, with every course unlocked.
4. Go to **Authentication → URL Configuration**:
   - Site URL: `https://juliusklahai.github.io/Auxa-academy/` (if this is left as `http://localhost:3000`, sign-in and reset-password emails open localhost)
   - Redirect URLs, add all three (the `**` lets the reset link carry `?reset=1` and covers /preview/):
     - `https://juliusklahai.github.io/Auxa-academy/**`
     - `io.github.juliusklahai.maestro://**` (the Android app)
     - `http://localhost:5173/**` (only for local development)
5. Go to **Authentication → Providers**:
   - Email is on by default (magic link).
   - Turn on Google if you want it. Google needs an OAuth client from Google Cloud Console.
6. Go to **Project Settings → API** and copy the **Project URL** and the **anon public** key. These two are safe to share and go in the front end.

## 2. Database and edge functions

Everything is ready to paste in `supabase/dashboard/`. Follow `supabase/dashboard/README.md`: one SQL file, then five functions, all through the Supabase dashboard with no command line.

## 3. Secrets (never paste these in chat or commit them)

Enter them in **Edge Functions → Secrets**, or with `supabase secrets set NAME=value`:

| Name | Where it comes from |
|---|---|
| STRIPE_SECRET_KEY | Stripe → Developers → API keys (`sk_live_...`) |
| STRIPE_WEBHOOK_SECRET | Shown when you create the webhook in step 4 (`whsec_...`) |
| STRIPE_PRICE_PRO | The ID of the $8.99/month price |
| STRIPE_PRICE_PLUS | The ID of the $15.99/month price |
| MONIME_ACCESS_TOKEN | Monime dashboard → Developers |
| MONIME_SPACE_ID | Monime dashboard (`spc-...`) |
| MONIME_WEBHOOK_PUBLIC_KEY | The ECDSA P-256 public key Monime shows after you create the webhook (not secret, but kept here) |
| APP_URL | `https://juliusklahai.github.io/Auxa-academy/` |
| APP_ORIGIN | `https://juliusklahai.github.io` |

## 4. Stripe

1. Go to **Products**. You have two monthly prices: $8.99 (Pro) and $15.99 (Plus).
   Check which ID is which before setting STRIPE_PRICE_PRO and STRIPE_PRICE_PLUS.
2. Go to **Developers → Webhooks → Add endpoint**:
   - URL: `https://doanokaruapkzzskwiuj.supabase.co/functions/v1/stripe-webhook`
   - Events: `checkout.session.completed`, `invoice.paid`, `customer.subscription.updated`, `customer.subscription.deleted`, `charge.refunded`, `charge.dispute.created`
3. Go to **Settings → Billing → Customer portal** and turn it on, so subscribers can cancel or change their card.

## 5. Monime

Monime has no auto-renewal, so these are sold as passes: 1 month or 12 months of Pro or Plus.

Monime has no price ids either. The amount is sent with each checkout, so **the admin sets the pass prices in the Auxa portal**: Account → Admin → Mobile money prices (run `supabase/migrations/0015_pass_prices.sql` once first; it starts them at SLE 200, 400, 1,600 and 3,200). A pass that isn't on sale there is hidden from learners.

1. Create a webhook pointing to `https://doanokaruapkzzskwiuj.supabase.co/functions/v1/monime-verify`.
2. Use the event `checkout_session.completed`.
3. Signing: choose **ECDSA P-256**. Monime shows a public key once the webhook is created. Add it as the secret `MONIME_WEBHOOK_PUBLIC_KEY` (paste the whole block, BEGIN and END lines included). Deliveries without a valid, fresh `Monime-Signature` are then refused. The function also re-reads every session from Monime before giving credit.

Even without the webhook, the app checks the payment itself when the buyer returns, and the server always re-fetches the session from Monime before giving credit.

## 6. Front end

These go in the GitHub repo's Actions variables, or in `.env.local` for testing:

```
VITE_SUPABASE_URL=https://<ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<anon key>
VITE_PRICE_PRO_LABEL=\$8.99 / month
VITE_PRICE_PLUS_LABEL=\$15.99 / month
VITE_PRICE_PASS_PRO_LABEL=SLE 200
VITE_PRICE_PASS_PLUS_LABEL=SLE 400
VITE_MONIME_ENABLED=true
```

## Free vs Pro

- **Free:** Levels 0 to 2, the Beginner songs, Easy singing, and microphone and MIDI listening.
- **Pro ($8.99 or SLE 200 a month):** Levels 3 to 6, the whole song library, Standard singing, and progress synced across devices.
- **Plus ($15.99 or SLE 400 a month):** everything, including Levels 7 to 9, Strict and Pro coach singing, and your own MusicXML and choir scores.
- A card Pro subscriber who picks Plus gets their subscription switched (prorated), not a second one.
- **Admin:** everything, plus the Admin tab (grant Pro or Plus time, remove it, change roles, see payments).

## Known limit

The gating runs in the browser, so a technical user could get around it. A later phase will serve the paid lessons and songs only after sign-in.
