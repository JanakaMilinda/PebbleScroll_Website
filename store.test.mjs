import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomBytes, createPrivateKey, createPublicKey, verify } from 'node:crypto';
import worker from './worker.mjs';

test('sandbox checkout, activation, renewal and recovery', async t => {
    const db = new DatabaseSync(':memory:');
    db.exec(readFileSync(new URL('migrations/0001_orders.sql', import.meta.url), 'utf8'));
    db.exec(readFileSync(new URL('migrations/0002_transfers.sql', import.meta.url), 'utf8'));
    let code;
    const seed = randomBytes(32);
    const env = {
        PAYPAL_MODE:'sandbox', PAYPAL_CLIENT_ID:'test', PAYPAL_SECRET:'test', PAYPAL_MERCHANT_ID:'seller',
        MAIL_FROM:'test@example.com', RESEND_API_KEY:'test', TEST_EMAIL:'sink@example.com',
        ISSUER_SEED:seed.toString('base64'),
        DB: { prepare(sql) {
            const stmt = db.prepare(sql);
            return { bind: (...args) => ({ run: () => stmt.run(...args), first: () => stmt.get(...args),
                all: () => ({ results: stmt.all(...args) }) }) };
        } }
    };
    const website = 'https://example.com';
    const id = 'PS-' + 'A'.repeat(32);
    const post = async (path, data) => {
        const r = await worker.fetch(new Request(website + '/api/' + path, {method:'POST',
            headers:{Origin:website,'Content-Type':'application/json'},body:JSON.stringify(data)}),env);
        return {status:r.status,...await r.json()};
    };
    let count = 0, mail = 0, captures = 0, mismatch = false, failEmail = false;
    const orders = new Map();
    t.mock.method(globalThis, 'fetch', async (url, opts) => {
        if (url.endsWith('/token')) return Response.json({access_token:'token'});
        if (url.includes('resend.com')) {
            if (failEmail) return new Response('',{status:500});
            assert.deepEqual(JSON.parse(opts.body).to,[env.TEST_EMAIL]);
            code = JSON.parse(opts.body).text.split('\n').at(-1);
            mail++;
            return Response.json({});
        }
        const [, orderID, action] = url.split('/orders')[1].split('/');
        if (!orderID) {
            const order = JSON.parse(opts.body);
            order.id = 'ORDER' + ++count;
            order.status = 'APPROVED';
            order.payer = {email_address:'buyer@example.com'};
            order.purchase_units[0].payee = {merchant_id:'seller'};
            orders.set(order.id, order);
            return Response.json({id:order.id,links:[{rel:'payer-action',href:'https://www.sandbox.paypal.com/checkoutnow'}]});
        }
        const order = orders.get(orderID);
        const unit = order.purchase_units[0];
        if (action === 'capture') {
            captures++;
            order.status='COMPLETED';
            unit.payments = {captures:[{id:'C'+orderID,status:'COMPLETED',amount:unit.amount,
                create_time:'2028-02-29T10:00:00Z'}]};
        }
        if (mismatch) return Response.json({...order,purchase_units:[{...unit,amount:{currency_code:'USD',value:'0.01'}}]});
        return Response.json(order);
    });
    const checkout = plan => post('order',{installation:id,plan,amount:'0.01'});
    assert.equal((await checkout('invalid')).status,400);
    const first = await checkout('annual');
    assert.equal(orders.get(first.id).purchase_units[0].amount.value,'4.99');
    assert.equal((await post('capture',{...first,receipt:'wrong'})).status,403);
    mismatch=true;
    assert.equal((await post('capture',first)).status,503);
    assert.equal(captures,0);
    mismatch=false;
    const result = await post('capture',first);
    assert.equal(result.sent,true);
    const parse = token => {
        const [prefix,payload,sig]=token.split('.');
        assert.equal(prefix,'PEBBLE-V1');
        const key=createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b657004220420','hex'),seed]),type:'pkcs8',format:'der'});
        assert.ok(verify(null,Buffer.from(payload,'base64'),createPublicKey(key),Buffer.from(sig,'base64')));
        return JSON.parse(Buffer.from(payload,'base64').toString());
    };
    assert.equal(parse(result.license).installationID,id);
    assert.equal(parse(result.license).expiresAt,Date.parse('2029-02-28T10:00:00Z')/1000);
    assert.equal((await post('capture',first)).license,result.license);
    assert.equal(captures,1);
    const renewal=await post('capture',await checkout('annual'));
    assert.equal(parse(renewal.license).expiresAt,Date.parse('2030-02-28T10:00:00Z')/1000);
    failEmail=true;
    const life=await post('capture',await checkout('lifetime'));
    assert.equal(life.sent,false);
    assert.equal(parse(life.license).expiresAt,undefined);
    failEmail=false;
    await worker.scheduled({},env);
    assert.equal(mail,3);
    await post('resend',{installation:id});
    await post('resend',{installation:id});
    assert.equal(mail,4);
    db.exec('UPDATE orders SET requested=0');
    const destination='PS-'+'B'.repeat(32);
    await post('transfer',{installation:id,destination});
    const proof={code,destination};
    assert.equal((await post('confirm-transfer',{code:'bad',destination})).status,400);
    assert.equal(parse((await post('confirm-transfer',proof)).license).installationID,destination);
    assert.equal((await post('confirm-transfer',proof)).status,400);
    env.PAYPAL_MODE='live';
    env.LIVE_ENABLED='true';
    assert.equal((await checkout('annual')).status,503);
    db.close();
});
