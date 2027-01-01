# PebbleScroll website Test

Only public/ is a web root. Open public/index.html for the static preview.
Real checkout requires the Worker, D1 and HTTPS. No card information passes
through this site. A PayPal redirect handles approval and the server captures
the order on return. Annual access renews manually from the later of capture
or the existing annual end for this installation in D1. A trial or a manually
issued license outside D1 does not extend a new order.

## Test without accounts

Use Node 24 or newer in Website and run:

    node --test store.test.mjs

This uses temporary SQLite, mock payments and mail, and an ephemeral signing key.
It makes no purchases. Test data never uses the real private key.

## Cloudflare sandbox

1. Install Node 24. From Website run `npx wrangler login` and
   `npx wrangler d1 create pebblescroll-orders`. Put the returned database_id
   into wrangler.toml. Run `npx wrangler d1 migrations apply DB --remote`.
2. Create a PayPal sandbox REST application and separate sandbox buyer.
   Verify a sender domain in Resend. Create an API key scoped to sending mail.
3. Configure these secrets with `npx wrangler secret put NAME` (one per line).
   Use the sandbox business merchant ID, not a buyer ID or client ID.

       PAYPAL_CLIENT_ID
       PAYPAL_SECRET
       PAYPAL_MERCHANT_ID
       RESEND_API_KEY
       MAIL_FROM
       TEST_EMAIL

   TEST_EMAIL receives all sandbox mail. For the sandbox issuer use:

       openssl rand -base64 32 | npx wrangler secret put ISSUER_SEED

4. Use `npx wrangler deploy` for the test environment. Restrict test access.
   Complete an annual and lifetime sandbox purchase with the sandbox buyer.
   Check cancellation, order return, recovery, transfers and email delivery.
   Sandbox keys cannot activate the shipping app. If the buyer closes the tab
   before returning from PayPal the site does not request capture. Once capture
   starts the scheduled job retries missed fulfillment and failed email.
   Review failed captures after seven days. Refunds and chargebacks require
   manual handling. An issued offline token cannot be revoked remotely.

## Before accepting live payments

Use a separate live Worker and D1 database. Apply both migrations. Confirm
prices, tax handling, support contact, privacy and refund terms. Configure
Cloudflare rate limits for the API. Replace the testing DMG with a Developer ID
signed and notarized installer, update the download notices and set the app's
checkout URL to your HTTPS site with #pricing. The current DMG is for local
testing. Do not distribute it as the final public release.

Use live PayPal REST credentials and merchant ID, a verified mail sender and
Resend API key in the live Worker. After confirming the Cloudflare account and
target, provision the existing 32-byte issuer seed from the developer Mac only:

    base64 < "$HOME/Library/Application Support/PebbleScroll Issuer/issuer.ed25519" | npx wrangler secret put ISSUER_SEED

Never store the issuer in a Git repository, browser code or public files.
The Worker checks its signing key against the public key embedded in the Mac app.
Set PAYPAL_MODE to live and LIVE_ENABLED to true in the live config only.
Deploy after reviewing all the checks above. Limit access to D1, which holds
installation IDs, payer emails, order references and licenses. Transfer codes
expire after 15 minutes and are stored as hashes. Set a retention policy
before launch. Reconcile disputes before reissuing or transferring licenses.
