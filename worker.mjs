const prices = { annual: '4.99', lifetime: '14.99' };
const releaseKey = 'XD+qO14h/6gFpdC+JyMzYZPt70opT+5qhYILOeLG098=';
const now = () => Math.floor(Date.now() / 1000);
const encode = value => new TextEncoder().encode(value);
const base64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
const digest = async value => base64(await crypto.subtle.digest('SHA-256', encode(value)));
const json = (value, status = 200) => Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const validID = id => typeof id === 'string' && /^PS-[A-F0-9]{32}$/.test(id);

async function signingKey(env) {
    const live = env.PAYPAL_MODE === 'live';
    if ((!live && !env.TEST_EMAIL) || (!live && env.PAYPAL_MODE !== 'sandbox') || (live && env.LIVE_ENABLED !== 'true') ||
        !env.DB || !env.PAYPAL_CLIENT_ID || !env.PAYPAL_SECRET || !env.PAYPAL_MERCHANT_ID ||
        !env.RESEND_API_KEY || !env.MAIL_FROM) throw Error('setup');
    // CryptoKit stores a raw 32-byte Ed25519 seed. Web Crypto imports PKCS#8.
    const seed = decode(env.ISSUER_SEED);
    if (seed.length !== 32) throw Error('key');
    const pkcs8 = new Uint8Array([48,46,2,1,0,48,5,6,3,43,101,112,4,34,4,32,...seed]);
    const key = await crypto.subtle.importKey('pkcs8', pkcs8, 'Ed25519', false, ['sign']);
    const pub = await crypto.subtle.importKey('raw', decode(releaseKey), 'Ed25519', false, ['verify']);
    const probe = encode('PebbleScroll issuer check');
    const signed = await crypto.subtle.sign('Ed25519', key, probe);
    if (await crypto.subtle.verify('Ed25519', pub, signed, probe) !== live) throw Error('mode');
    return key;
}

async function paypal(env) {
    const host = env.PAYPAL_MODE === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
    const auth = await fetch(host + '/v1/oauth2/token', {
        method: 'POST', body: 'grant_type=client_credentials',
        headers: { Authorization: 'Basic ' + btoa(env.PAYPAL_CLIENT_ID + ':' + env.PAYPAL_SECRET),
            'Content-Type': 'application/x-www-form-urlencoded' }
    });
    if (!auth.ok) throw Error('auth');
    const token = (await auth.json()).access_token;
    return async (path, body, requestID) => {
        const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json', Prefer: 'return=representation' };
        if (requestID) headers['PayPal-Request-Id'] = requestID;
        const result = await fetch(host + '/v2/checkout/orders' + path, {
            method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body)
        });
        if (!result.ok) throw Error('order');
        return result.json();
    };
}

async function createOrder(env, data, origin) {
    const { plan, installation } = data;
    if (!Object.hasOwn(prices, plan) || typeof plan !== 'string' || !validID(installation)) return json({ error: 'Check your plan and installation ID.' }, 400);
    const amount = prices[plan];
    const api = await paypal(env);
    const order = await api('', {
        intent: 'CAPTURE',
        purchase_units: [{ description: 'PebbleScroll ' + plan, amount: { currency_code: 'USD', value: amount } }],
        payment_source: { paypal: { experience_context: {
            shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW',
            return_url: origin + '/?payment=return', cancel_url: origin + '/?payment=cancel'
        } } }
    }, crypto.randomUUID());
    const link = order.links.find(item => ['payer-action', 'approve'].includes(item.rel));
    const url = new URL(link.href);
    const expected = env.PAYPAL_MODE === 'live' ? 'www.paypal.com' : 'www.sandbox.paypal.com';
    if (url.origin !== 'https://' + expected) throw Error('checkout');
    const receipt = crypto.randomUUID();
    await env.DB.prepare('INSERT INTO orders(id,mode,installation,plan,amount,receipt,created) VALUES(?,?,?,?,?,?,?)')
        .bind(order.id, env.PAYPAL_MODE, installation, plan, amount, await digest(receipt), now()).run();
    return json({ id: order.id, receipt, url: url.href });
}

function validateOrder(env, row, order) {
    const unit = order.purchase_units?.[0];
    if (order.id !== row.id || order.intent !== 'CAPTURE' || order.purchase_units?.length !== 1 ||
        unit.payee?.merchant_id !== env.PAYPAL_MERCHANT_ID || unit.amount?.currency_code !== 'USD' ||
        unit.amount.value !== row.amount) throw Error('mismatch');
    return unit;
}

async function issue(env, row, key) {
    const fields = { product: 'PebbleScroll', installationID: row.installation, licenseID: row.capture,
        plan: row.plan, issuedAt: row.issued };
    if (row.plan === 'annual') fields.expiresAt = row.expires;
    const payload = encode(JSON.stringify(fields));
    const signature = await crypto.subtle.sign('Ed25519', key, payload);
    const license = 'PEBBLE-V1.' + base64(payload) + '.' + base64(signature);
    await env.DB.prepare('UPDATE orders SET license=? WHERE id=?').bind(license, row.id).run();
    return license;
}

async function requestTransfer(env, data) {
    if (!validID(data.installation) || !validID(data.destination) || data.installation === data.destination)
        return json({}, 400);
    const code = crypto.randomUUID();
    const year = new Date().getUTCFullYear();
    const row = await env.DB.prepare(`UPDATE orders SET requested=?, transfer_hash=?, transfer_until=?, destination=?
        WHERE id=(SELECT id FROM orders WHERE mode=? AND installation=? AND sent=1 AND
        (plan='lifetime' OR expires>?) ORDER BY plan='lifetime' DESC, expires DESC LIMIT 1)
        AND requested<? AND (transfer_year IS NULL OR transfer_year<>? OR transfers<2) RETURNING *`)
        .bind(now(), await digest(code), now()+900, data.destination, env.PAYPAL_MODE, data.installation,
            now(), now()-600, year).first();
    if (row) {
        const result = await fetch('https://api.resend.com/emails', {
            method:'POST', headers:{ Authorization:'Bearer '+env.RESEND_API_KEY,'Content-Type':'application/json' },
            body:JSON.stringify({from:env.MAIL_FROM, to:[row.mode==='sandbox' ? env.TEST_EMAIL : row.email],
                subject:'Confirm your PebbleScroll license transfer',
                text:'Move your license to '+data.destination+'? Only enter this code on the PebbleScroll site if you requested this change. It expires in 15 minutes. Never share it.\n\n'+code})
        });
        if (!result.ok) throw Error('mail');
    }
    return json({ok:true});
}

async function confirmTransfer(env, data, key) {
    if (!validID(data.destination) || typeof data.code !== 'string') return json({},400);
    const year = new Date().getUTCFullYear();
    const row = await env.DB.prepare(`UPDATE orders SET installation=destination, transfer_hash=NULL,
        destination=NULL, license=NULL, sent=0, transfer_year=?, requested=0,
        transfers=CASE WHEN transfer_year=? THEN transfers+1 ELSE 1 END
        WHERE mode=? AND transfer_hash=? AND destination=? AND transfer_until>? AND
        (plan='lifetime' OR expires>?) RETURNING *`)
        .bind(year,year,env.PAYPAL_MODE,await digest(data.code),data.destination,now(),now()).first();
    if (!row) return json({error:'Invalid or expired transfer code.'},400);
    return json(await fulfill(env,row,key));
}

async function deliver(env, row, license, resend = false) {
    const sandbox = row.mode === 'sandbox';
    const response = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json',
            'Idempotency-Key': 'pebble-' + row.id + '-' + row.installation + (resend ? '-' + row.requested : '') },
        body: JSON.stringify({ from: env.MAIL_FROM, to: [sandbox ? env.TEST_EMAIL : row.email],
            subject: (sandbox ? '[TEST] ' : '') + 'Your PebbleScroll ' + row.plan + ' license',
            text: 'Order ' + row.id + '\nInstallation ' + row.installation +
                '\n\nOpen PebbleScroll settings, click the license button, paste this key and choose Activate.\n\n' + license +
                (sandbox ? '\n\nSandbox key. This cannot activate the release app.' : '') })
    });
    if (!response.ok) throw Error('mail');
    await env.DB.prepare('UPDATE orders SET sent=1 WHERE id=?').bind(row.id).run();
}

async function fulfill(env, row, key) {
    if (!row.capture) {
        const api = await paypal(env);
        let order = await api('/' + row.id);
        validateOrder(env, row, order);
        if (order.status === 'APPROVED') {
            order = await api('/' + row.id + '/capture', {}, 'capture-' + row.id);
        }
        const unit = validateOrder(env, row, order);
        const captures = unit.payments?.captures;
        const capture = captures?.[0];
        if (order.status !== 'COMPLETED' || captures?.length !== 1 || !capture.id ||
            capture.status !== 'COMPLETED' || capture.amount.currency_code !== 'USD' ||
            capture.amount.value !== row.amount || !order.payer?.email_address) throw Error('unconfirmed');
        const issued = Math.floor(Date.parse(capture.create_time) / 1000);
        if (!Number.isFinite(issued)) throw Error('timestamp');
        // One atomic statement extends existing access exactly once, even on retries.
        await env.DB.prepare(`WITH period AS (
            SELECT max(?,coalesce(max(expires),0)) AS start FROM orders WHERE mode=? AND installation=?
        ) UPDATE orders SET capture=?, email=?, issued=?,
          expires=CASE WHEN plan='annual' THEN (SELECT start + 86400 *
          (julianday(date(start,'unixepoch','+1 year', CASE WHEN strftime('%m-%d',start,'unixepoch')='02-29'
          THEN '-1 day' ELSE '+0 days' END)) - julianday(date(start,'unixepoch'))) FROM period) END
          WHERE id=? AND capture IS NULL`)
            .bind(issued, row.mode, row.installation, capture.id, order.payer.email_address, issued, row.id).run();
        row = await env.DB.prepare('SELECT * FROM orders WHERE id=?').bind(row.id).first();
    }
    const license = row.license || await issue(env, row, key);
    if (!row.sent) {
        try { await deliver(env, row, license); row.sent = 1; } catch { /* scheduled retry */ }
    }
    return { license, sent: !!row.sent, sandbox: row.mode === 'sandbox' };
}

export default {
    async fetch(request, env) {
        const url = new URL(request.url);
        if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
        if (request.method !== 'POST' || request.headers.get('Origin') !== url.origin ||
            request.headers.get('Content-Type') !== 'application/json') return json({}, 403);
        try {
            const data = await request.json();
            const key = await signingKey(env);
            if (url.pathname === '/api/order') return await createOrder(env, data, url.origin);
            if (url.pathname === '/api/transfer') return await requestTransfer(env, data);
            if (url.pathname === '/api/confirm-transfer') return await confirmTransfer(env, data, key);
            if (url.pathname === '/api/resend') {
                if (!validID(data.installation)) return json({}, 400);
                const row = await env.DB.prepare(`UPDATE orders SET requested=? WHERE id=(
                    SELECT id FROM orders WHERE installation=? AND mode=? AND license IS NOT NULL
                    ORDER BY plan='lifetime' DESC, expires DESC LIMIT 1
                ) AND requested < ? RETURNING *`).bind(now(), data.installation, env.PAYPAL_MODE, now()-600).first();
                if (row) await deliver(env, row, row.license, true);
                return json({ ok: true });
            }
            if (url.pathname !== '/api/capture') return json({}, 404);
            const row = await env.DB.prepare('SELECT * FROM orders WHERE id=? AND mode=?').bind(data.id, env.PAYPAL_MODE).first();
            if (!row || typeof data.receipt !== 'string' || row.receipt !== await digest(data.receipt)) return json({}, 403);
            await env.DB.prepare('UPDATE orders SET capturing=1 WHERE id=?').bind(row.id).run();
            return json(await fulfill(env, row, key));
        } catch {
            return json({ error: 'Checkout is temporarily unavailable.' }, 503);
        }
    },
    async scheduled(event, env) {
        const key = await signingKey(env);
        const rows = await env.DB.prepare('SELECT * FROM orders WHERE mode=? AND capturing=1 AND sent=0 AND (created>? OR capture IS NOT NULL) ORDER BY random() LIMIT 10')
            .bind(env.PAYPAL_MODE, now()-604800).all();
        for (const row of rows.results) {
            try { await fulfill(env, row, key); } catch { console.warn('Order needs retry', row.id); }
        }
        await env.DB.prepare('DELETE FROM orders WHERE capturing=0 AND created<?').bind(now()-86400).run();
    }
};
