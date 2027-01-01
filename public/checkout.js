(() => {
    const get = id => document.getElementById(id);
    const dialog = get('checkout');
    const form = get('order');
    const idField = get('installation');
    const submit = get('submit-order');
    const notice = get('notice');
    const retry = get('retry');
    const query = new URLSearchParams(location.search);
    const mode = query.get('payment');
    const orderID = query.get('token');
    let plan;
    let busy = false;

    async function post(path, body) {
        if (location.protocol === 'file:') throw Error('offline');
        const response = await fetch('/api/' + path, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body), signal: AbortSignal.timeout(30000)
        });
        if (!response.ok) throw Error('unavailable');
        return response.json();
    }

    function show(title) {
        get('checkout-title').textContent = title;
        get('receipt').hidden = true;
        form.hidden = true;
        retry.hidden = true;
        notice.textContent = '';
        if (!dialog.open) dialog.showModal();
    }
    get('dismiss').onclick = () => dialog.close();
    for (const button of document.querySelectorAll('[data-plan]')) {
        button.onclick = () => {
            if (busy) return;
            plan = button.dataset.plan;
            const recover = plan === 'resend';
            const transfer = plan === 'transfer';
            show(transfer ? 'Move to another Mac' : recover ? 'Recover your license' : button.closest('article').querySelector('h3').textContent +
                ' · ' + button.closest('article').querySelector('strong').textContent + ' USD');
            form.hidden = false;
            get('terms').hidden = recover || transfer;
            get('transfer').hidden = !transfer;
            get('verification').hidden = true;
            get('code').value = '';
            submit.textContent = transfer ? 'Send confirmation code' : recover ? 'Resend to PayPal email' : 'Continue to PayPal';
            idField.focus();
        };
    }
    form.onsubmit = async event => {
        event.preventDefault();
        const installation = idField.value.trim().toUpperCase();
        if (!/^PS-[A-F0-9]{32}$/.test(installation)) {
            notice.textContent = 'Paste the full installation ID starting with PS- followed by 32 hexadecimal characters.';
            idField.focus();
            return;
        }
        if (busy) return;
        busy = submit.disabled = true;
        notice.textContent = 'Please wait…';
        try {
            if (plan === 'transfer') {
                const destination = get('destination').value.trim().toUpperCase();
                if (destination === installation || !/^PS-[A-F0-9]{32}$/.test(destination)) {
                    notice.textContent = 'Enter a different, valid new installation ID.';
                    return;
                }
                if (get('verification').hidden) {
                    await post('transfer', { installation, destination });
                    get('verification').hidden = false;
                    submit.textContent = 'Confirm transfer';
                    notice.textContent = 'If eligible, your email code will arrive shortly. It expires in 15 minutes.';
                } else {
                    const result = await post('confirm-transfer', { destination, code: get('code').value.trim() });
                    showLicense(result);
                }
            } else if (plan === 'resend') {
                await post('resend', { installation });
                notice.textContent = 'If a license exists, check the email used for PayPal. Allow ten minutes between requests.';
                form.hidden = true;
            } else {
                const order = await post('order', { installation, plan });
                sessionStorage.setItem('pebble-' + order.id, order.receipt);
                location.assign(order.url);
            }
        } catch {
            notice.textContent = plan === 'transfer' ? 'Could not complete the transfer. Check the code and installation IDs or try again later.' : 'The store is not available right now. No payment was taken.';
        } finally { busy = submit.disabled = false; }
    };

    function showLicense(result) {
        form.hidden = true;
        get('copy-license').textContent = 'Copy license';
        if (!result.license) throw Error('pending');
        get('checkout-title').textContent = result.sandbox ? 'Sandbox test complete' : 'Your license is ready';
        notice.textContent = result.sandbox ? 'This test key cannot activate the release app.' :
            (result.sent ? 'We also emailed your key.' : 'Save this key now. Email delivery is pending.');
        get('license').value = result.license;
        get('receipt').hidden = false;
    }

    async function confirmPayment() {
        show('Checking your payment');
        busy = true;
        notice.textContent = 'Waiting for confirmation from PayPal…';
        try {
            const receipt = sessionStorage.getItem('pebble-' + orderID);
            if (!receipt) throw Error('session');
            const result = await post('capture', { id: orderID, receipt });
            showLicense(result);
        } catch {
            get('checkout-title').textContent = 'Payment unconfirmed';
            notice.textContent = 'Do not pay again. Retry in the original browser tab or use Resend my license if you were charged.';
            retry.hidden = false;
        } finally { busy = false; }
    }
    retry.onclick = confirmPayment;
    get('copy-license').onclick = async () => {
        try {
            await navigator.clipboard.writeText(get('license').value);
            get('copy-license').textContent = 'Copied';
        } catch { get('license').select(); notice.textContent = 'Copy the selected text with Command-C.'; }
    };
    if (mode === 'return' && orderID) confirmPayment();
    if (mode === 'cancel') {
        show('Checkout canceled');
        notice.textContent = 'You can return to the plans whenever you’re ready.';
        history.replaceState(null, '', location.pathname + '#pricing');
    }
})();
