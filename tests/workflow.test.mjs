import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { dateToday, invoiceDraft, parseTransaction } from '../src/billing.js';

let dir, options, server, origin;
const password = 'test-passphrase-for-fixtures';

async function start(gateway = false) {
    const entry = gateway ? ['--input-type=module', '-e', `
        import { createServer } from 'node:http';
        import handler from './api/gateway.mjs';
        createServer(handler).listen(Number(process.env.PORT), '127.0.0.1', () => console.log('Ready'));
    `] : ['server/index.mjs'];
    server = spawn(process.execPath, entry, options);
    await Promise.race([
        once(server.stdout, 'data'),
        once(server, 'exit').then(([code]) => { throw new Error('Server exited: ' + code); })
    ]);
}

async function stop() {
    if (server && server.exitCode === null && server.signalCode === null) {
        const exited = once(server, 'exit');
        server.kill();
        await exited;
    }
}

before(async () => {
    const probe = createServer().listen(0, '127.0.0.1');
    await once(probe, 'listening');
    const { port } = probe.address();
    await new Promise((resolve) => probe.close(resolve));
    origin = 'http://127.0.0.1:' + port;
    dir = await mkdtemp(join(tmpdir(), 'voice-to-bill-'));
    options = { env: { ...process.env, BILLING_DB: join(dir, 'test.sqlite'), BILLING_ORIGIN: origin, BILLING_HOST: '127.0.0.1', PORT: String(port), BILLING_ACCOUNT_PASSWORD: password } };
    for (const name of ['first', 'second']) {
        execFileSync(process.execPath, ['server/account.mjs', name + '@example.test', name + ' Business', 'Sample billing address'], options);
    }
    await start();
});

after(async () => {
    await stop();
    if (dir) await rm(dir, { recursive: true, force: true });
});

async function call(path, { input, cookie, requestOrigin = origin, status = 200 } = {}) {
    const headers = cookie ? { Cookie: cookie } : {};
    if (input !== undefined) Object.assign(headers, { Origin: requestOrigin, 'Content-Type': 'application/json' });
    const response = await fetch(origin + '/api/' + path, {
        headers, method: input === undefined ? 'GET' : 'POST', body: input === undefined ? undefined : JSON.stringify(input)
    });
    const result = await response.json();
    assert.equal(response.status, status, JSON.stringify(result));
    return { result, cookie: response.headers.get('set-cookie')?.split(';')[0] };
}

test('the advertised voice example preserves the customer and price', () => {
    const { customerName, ...item } = parseTransaction('Sell 5 laptops to Arjun Technologies at ₹40,000 each with 18% GST');
    assert.equal(customerName, 'Arjun Technologies');
    assert.equal(invoiceDraft({ items: [item] }).totalAmount, 236000);
    const { customerName: other, unitPrice } = parseTransaction('Sell 2 laptops to A-1 Traders at 250.50 with 18% GST');
    assert.equal(other, 'A-1 Traders');
    assert.equal(unitPrice, '250.50');
    assert.match(dateToday(), /^\d{4}-\d{2}-\d{2}$/);
});

test('account isolation, customer and invoice lifecycle, retry safety and restart persistence', async () => {
    assert.deepEqual((await call('healthz')).result, { ok: true });
    await call('workspace', { status: 401 });
    const { cookie } = await call('login', { input: { email: 'first@example.test', password } });
    const { cookie: otherCookie } = await call('login', { input: { email: 'second@example.test', password } });
    await call('customers', { cookie, input: { name: 'Example' }, requestOrigin: 'https://elsewhere.example', status: 403 });
    const { result: customer } = await call('customers', { cookie, input: { name: 'Example', address: 'Original address' } });
    await call('customers', { cookie, input: { name: 'example' }, status: 409 });
    const input = { customerId: customer.id, requestId: 'invoice-test', dueDays: 15, items: [{ productName: 'Item', quantity: '2', unitPrice: '50.50', gstPercentage: '18' }] };
    const draftInput = { customerId: customer.id, dueDays: '15', items: [{ productName: 'Incomplete item' }] };
    const { result: originalDraft } = await call('drafts', { cookie, input: draftInput });
    const { result: savedDraft } = await call('drafts', { cookie, input: { ...draftInput, items: input.items, version: originalDraft.version } });
    assert.equal((await call('workspace', { cookie: otherCookie })).result.draft, null);
    assert.equal((await call('workspace', { cookie })).result.draft.items[0].unitPrice, '50.50');
    await call('drafts/discard', { cookie, input: { version: originalDraft.version }, status: 409 });
    await call('invoices', { cookie: otherCookie, input, status: 400 });
    await call('invoices', { cookie, input: { ...input, draftVersion: originalDraft.version }, status: 409 });
    await call('invoices', { cookie, input: { ...input, items: [], draftVersion: savedDraft.version }, status: 400 });
    assert.equal((await call('workspace', { cookie })).result.draft.version, savedDraft.version);
    const { result: invoice } = await call('invoices', { cookie, input: { ...input, draftVersion: savedDraft.version }, status: 201 });
    assert.equal((await call('workspace', { cookie })).result.draft, null);
    assert.equal(invoice.totalAmount, 119.18);
    assert.equal((await call('invoices', { cookie, input })).result.id, invoice.id);
    await call('customers', { cookie, input: { ...customer, address: 'New address' } });
    await call('customers/archive', { cookie, input: { id: customer.id, archived: true } });
    await call('invoices', { cookie, input: { ...input, requestId: 'invoice-archived' }, status: 400 });
    await call('payments', { cookie: otherCookie, input: { invoiceId: invoice.id, amount: '40', requestId: 'payment-one' }, status: 404 });
    const payment = { invoiceId: invoice.id, amount: '40', requestId: 'payment-one' };
    await call('payments', { cookie, input: payment, status: 201 });
    await call('payments', { cookie, input: payment });
    await call('payments', { cookie, input: { ...payment, requestId: 'over', amount: '80' }, status: 400 });
    await call('payments', { cookie, input: { ...payment, requestId: 'payment-two', amount: '79.18' }, status: 201 });
    await stop();
    await start(true);
    assert.deepEqual((await call('gateway?__billing_route=healthz')).result, { ok: true });
    const { result: workspace } = await call('workspace', { cookie });
    assert.equal(workspace.invoices.length, 1);
    assert.equal(workspace.invoices[0].payments.length, 2);
    assert.equal(workspace.invoices[0].customer.address, 'Original address');
    assert.equal(workspace.customers[0].address, 'New address');
    assert.deepEqual((await call('workspace', { cookie: otherCookie })).result.invoices, []);
    const correction = { invoiceId: invoice.id, reason: 'Sample correction' };
    await call('invoices/void', { cookie, input: correction, status: 400 });
    await call('payments/reverse', { cookie, input: { ...correction, paymentId: 'payment-one' } });
    await call('payments/reverse', { cookie, input: { ...correction, paymentId: 'payment-two' } });
    const { result: voided } = await call('invoices/void', { cookie, input: correction });
    assert.equal(voided.voided.reason, correction.reason);
    assert.equal(voided.payments.length, 2);
    await call('payments', { cookie, input: { ...payment, requestId: 'new-payment' }, status: 400 });
    await call('logout', { cookie, input: {} });
    await call('workspace', { cookie, status: 401 });
});
