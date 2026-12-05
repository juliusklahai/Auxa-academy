# Instant push notifications: setup

Every news post you publish in **Admin → News** is pushed at once:

- **Android app:** through Firebase.
- **Browsers:** through Web Push. That covers desktop, Android Chrome, and iPhones once Auxa is added to the home screen.

Until Firebase is set up, the Android app checks for news every hour.

## 1. Database and function (about 5 minutes)

1. Open Supabase → **SQL Editor** → **New query**.
   - Paste all of `supabase/migrations/0013_push.sql` and press **Run**.
   - It should say "Success".
2. Go to **Edge Functions** → **Deploy a new function** → **Via Editor**.
   - Name it **push-send**.
   - Paste all of `supabase/dashboard/push-send.ts` and press **Deploy**.
3. Open push-send's settings and switch **"Verify JWT" off**.
   - The database calls it with its own secret, and browsers ask it for the public push key.

Browser push now works. Nothing else is needed: the function makes its own browser push keys on first use.


> **After any redeploy from the dashboard editor**, open the function's Settings and check "Verify JWT". Redeploying can turn it back on. It must stay **off** for `push-send`, `stripe-webhook` and `monime-verify` (they are called by the database, Stripe and Monime, which send no sign-in), and **on** for everything else.

## 2. Firebase for the Android app (about 10 minutes, free)

Firebase is Google's free service that delivers notifications to Android phones instantly.

1. Go to https://console.firebase.google.com and sign in with a Google account.
2. Create the project:
   - Click **Create a project** and name it **Auxa**.
   - You can turn off Google Analytics.
   - Click **Create**.
3. Add the Android app:
   - On the project page, click the **Android** icon ("Add app").
   - Package name: **com.auxa.academy** (exactly). App nickname: Auxa.
   - Click **Register app**.
4. Click **Download google-services.json**.
   - This file holds public settings only. It is not a secret key.
   - You can skip the remaining steps of that wizard (they're for developers; the build already does them).
5. Put that file in GitHub:
   - Open the repo on GitHub → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**.
   - Name: **GOOGLE_SERVICES_JSON**
   - Value: open google-services.json in any text editor, copy everything, and paste it in.
6. Make the sending key. **This one IS secret. Never paste it in chat.**
   - In Firebase, click the gear → **Project settings** → **Service accounts**.
   - Click **Generate new private key** → **Generate key**. A .json file downloads.
7. Put that key in Supabase:
   - Go to Supabase → **Edge Functions** → **Secrets** → **Add new secret**.
   - Name: **FCM_SERVICE_ACCOUNT**
   - Value: open the downloaded key file, copy everything, and paste it in.
8. Tell Claude "Firebase is set up". The next Android build then includes it. Install the new APK and open Auxa once, so it can register.

## 3. Try it

1. Make sure notifications are allowed for Auxa on your phone (the bell in the app → Allow notifications).
2. In **Admin → News**, post something short.
3. It should arrive within seconds, even with Auxa closed.

If it doesn't arrive, check **Edge Functions → push-send → Logs**:

- `"sent": 0` with `"devices": 0` means no phone or browser has registered yet. Open the new app once.
- `"phones": "FCM_SERVICE_ACCOUNT not set"` means step 2.7 is missing.
