import { createServer } from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { resolve, extname, sep } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { db, matchesPassword, hashToken } from './db.mjs';
import { amountInPaise, balances, dateInDays, dateToday, field, invoiceDraft, validateCustomer } from '../src/billing.js';

const port = Number(process.env.PORT || 3000);
const origin = new URL(process.env.BILLING_ORIGIN || 'http://localhost:' + port);
if (origin.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(origin.hostname)) {
    throw new Error('Set BILLING_ORIGIN to the public HTTPS origin.');
}
const secure = origin.protocol === 'https:' ? '; Secure' : '';
const dist = resolve('dist');
const sessionAge = 8 * 60 * 60;
const attempts = new Map();
const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };

function fail(status, message) {
    throw Object.assign(new Error(message), { status });
}

function json(res, status, value) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(value));
}

async function body(req) {
    if (req.headers.origin !== origin.origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) {
        fail(403, 'Request could not be verified.');
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
        size += chunk.length;
        if (size > 65536) fail(413, 'Request is too large.');
        chunks.push(chunk);
    }
    let result;
    try { result = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { fail(400, 'Request is invalid.'); }
    if (!result || typeof result !== 'object' || Array.isArray(result)) fail(400, 'Request is invalid.');
    return result;
}

function validate(fn) {
    try { return fn(); }
    catch (error) { fail(400, error.message); }
}

function authenticate(req) {
    const token = req.headers.cookie?.match(/(?:^|;\s*)billing_session=([a-f0-9]{64})(?:;|$)/)?.[1];
    if (!token) fail(401, 'Sign in to continue.');
    const account = db.prepare(`
        SELECT accounts.* FROM accounts JOIN sessions ON accounts.id = sessions.account_id
        WHERE sessions.token = ? AND sessions.expires > ?
    `).get(hashToken(token), Date.now());
    if (!account) fail(401, 'Your session ended. Sign in again.');
    return { account, token };
}

function sessionCookie(token, age) {
    return 'billing_session=' + token + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + age + secure;
}

function rateLimit(key, maximum) {
    const now = Date.now();
    const entry = attempts.get(key);
    if (entry && entry.until > now) {
        if (entry.count >= maximum) fail(429, 'Too many sign-in attempts. Try again in 15 minutes.');
        entry.count++;
        return;
    }
    if (attempts.size >= 10000) fail(429, 'Sign-in is temporarily busy. Try again shortly.');
    attempts.set(key, { count: 1, until: now + 900000 });
}

setInterval(() => {
    for (const [key, entry] of attempts) if (entry.until <= Date.now()) attempts.delete(key);
    db.prepare('DELETE FROM sessions WHERE expires <= ?').run(Date.now());
}, 60000).unref();

async function api(req, res, pathname) {
    const method = req.method;
    const input = method === 'POST' ? await body(req) : null;
    if (method === 'POST' && pathname === '/api/login') {
        const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : '';
        const password = input.password;
        if (!email || email.length > 254 || typeof password !== 'string' || password.length > 256) fail(400, 'Enter your email and password.');
        rateLimit('ip:' + req.socket.remoteAddress, 120);
        rateLimit('email:' + email, 10);
        const account = db.prepare('SELECT id, password FROM accounts WHERE email = ?').get(email);
        if (!matchesPassword(password, account?.password)) fail(401, 'Email or password is incorrect.');
        attempts.delete('email:' + email);
        const token = randomBytes(32).toString('hex');
        db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(hashToken(token), account.id, Date.now() + sessionAge * 1000);
        res.setHeader('Set-Cookie', sessionCookie(token, sessionAge));
        return json(res, 200, { ok: true });
    }

    const { account, token } = authenticate(req);
    if (method === 'POST' && pathname === '/api/logout') {
        db.prepare('DELETE FROM sessions WHERE token = ?').run(hashToken(token));
        res.setHeader('Set-Cookie', sessionCookie('', 0));
        return json(res, 200, { ok: true });
    }
    const customers = JSON.parse(account.customers);
    const invoices = JSON.parse(account.invoices);
    if (method === 'GET' && pathname === '/api/workspace') {
        const saved = db.prepare('SELECT version, content FROM billing_drafts WHERE account_id = ?').get(account.id);
        const draft = saved ? { ...JSON.parse(saved.content), version: saved.version } : null;
        return json(res, 200, { email: account.email, business: JSON.parse(account.business), customers, invoices, draft });
    }
    if (method !== 'POST') fail(404, 'Page not found.');

    if (pathname === '/api/drafts' || pathname === '/api/drafts/discard') {
        const saved = db.prepare('SELECT version FROM billing_drafts WHERE account_id = ?').get(account.id);
        if ((input.version ?? null) !== (saved?.version ?? null)) fail(409, 'The saved draft changed. Refresh the workspace before continuing.');
        if (pathname.endsWith('/discard')) {
            if (saved && !db.prepare('DELETE FROM billing_drafts WHERE account_id = ? AND version = ?').run(account.id, saved.version).changes) {
                fail(409, 'The saved draft changed. Refresh the workspace before continuing.');
            }
            return json(res, 200, null);
        }
        const draft = validate(() => {
            if (!Array.isArray(input.items) || !input.items.length || input.items.length > 50) throw new Error('Add 1 to 50 draft items.');
            const optional = (value, label, max) => field(value, label, max, false);
            return {
                customerId: optional(input.customerId, 'Customer', 40),
                dueDays: optional(input.dueDays, 'Payment terms', 10),
                items: input.items.map((item) => ({
                    productName: optional(item?.productName, 'Description', 150),
                    quantity: optional(item?.quantity, 'Quantity', 30),
                    unitPrice: optional(item?.unitPrice, 'Unit price', 30),
                    gstPercentage: optional(item?.gstPercentage, 'Tax rate', 30)
                })),
                savedAt: new Date().toISOString()
            };
        });
        const version = randomUUID();
        const result = saved ?
            db.prepare('UPDATE billing_drafts SET version = ?, content = ? WHERE account_id = ? AND version = ?').run(version, JSON.stringify(draft), account.id, saved.version) :
            db.prepare('INSERT OR IGNORE INTO billing_drafts VALUES (?, ?, ?)').run(account.id, version, JSON.stringify(draft));
        if (!result.changes) fail(409, 'The saved draft changed. Refresh the workspace before continuing.');
        return json(res, 200, { ...draft, version });
    }

    // Compare-and-swap prevents another process from overwriting concurrently committed changes.
    function save(newCustomers, newInvoices, sequence = account.sequence) {
        const result = db.prepare(`
            UPDATE accounts SET customers = ?, invoices = ?, sequence = ?
            WHERE id = ? AND customers = ? AND invoices = ? AND sequence = ?
        `).run(JSON.stringify(newCustomers), JSON.stringify(newInvoices), sequence, account.id, account.customers, account.invoices, account.sequence);
        if (!result.changes) fail(409, 'Workspace changed. Try again after refreshing.');
    }

    if (pathname === '/api/customers') {
        const customer = validate(() => validateCustomer(input));
        const previous = input.id ? customers.find((record) => record.id === input.id) : null;
        if (input.id && !previous) fail(404, 'Customer not found.');
        const duplicate = customers.find((record) => record.id !== previous?.id && (
            (customer.gstin && record.gstin === customer.gstin) ||
            (record.name.toLowerCase() === customer.name.toLowerCase() && record.email.toLowerCase() === customer.email.toLowerCase())
        ));
        if (duplicate) fail(409, 'A matching customer already exists. Search the directory, including archived customers.');
        const result = { ...customer, id: previous?.id ?? randomUUID(), archived: previous?.archived ?? false };
        save(previous ? customers.map((record) => record.id === result.id ? result : record) : [result, ...customers], invoices);
        return json(res, 200, result);
    }
    if (pathname === '/api/customers/archive') {
        const customer = customers.find((record) => record.id === input.id);
        if (!customer) fail(404, 'Customer not found.');
        if (typeof input.archived !== 'boolean') fail(400, 'Choose an archive state.');
        customer.archived = input.archived;
        save(customers, invoices);
        return json(res, 200, customer);
    }
    if (pathname === '/api/invoices') {
        const requestId = validate(() => field(input.requestId, 'Request ID', 80));
        const existing = invoices.find((record) => record.requestId === requestId);
        if (existing) return json(res, 200, existing);
        const customer = input.customerId ? customers.find((record) => record.id === input.customerId && !record.archived) : null;
        if (input.customerId && !customer) fail(400, 'Select an active customer.');
        if (!customer && input.walkIn !== true) fail(400, 'Select a customer or explicitly choose walk-in.');
        const draft = validate(() => invoiceDraft(input));
        const date = dateToday();
        const days = input.dueDays;
        if (!Number.isInteger(days) || days < 0 || days > 365) fail(400, 'Payment terms must be 0 to 365 days.');
        const sequence = account.sequence + 1;
        const invoice = {
            ...draft, requestId, id: randomUUID(),
            number: 'INV-' + date.slice(0, 4) + '-' + String(sequence).padStart(5, '0'),
            date, dueDate: dateInDays(date, days), customerId: customer?.id ?? null,
            customerName: customer?.name ?? 'Walk-in Customer',
            customer: customer ? { name: customer.name, address: customer.address, gstin: customer.gstin } : null,
            business: JSON.parse(account.business), payments: []
        };
        db.exec('BEGIN IMMEDIATE');
        try {
            if (input.draftVersion) {
                const result = db.prepare('DELETE FROM billing_drafts WHERE account_id = ? AND version = ?').run(account.id, input.draftVersion);
                if (!result.changes) fail(409, 'The saved draft changed. Refresh it before issuing.');
            }
            save(customers, [invoice, ...invoices], sequence);
            db.exec('COMMIT');
        } catch (error) {
            db.exec('ROLLBACK');
            throw error;
        }
        return json(res, 201, invoice);
    }
    if (pathname === '/api/payments') {
        const invoice = invoices.find((record) => record.id === input.invoiceId);
        if (!invoice) fail(404, 'Invoice not found.');
        const requestId = validate(() => field(input.requestId, 'Request ID', 80));
        const existing = invoice.payments.find((record) => record.id === requestId);
        if (existing) return json(res, 200, invoice);
        if (invoice.voided) fail(400, 'Payments cannot be recorded on a void invoice.');
        const amountPaise = validate(() => amountInPaise(input.amount));
        if (amountPaise > balances(invoice).outstandingPaise) fail(400, 'Payment exceeds the outstanding balance.');
        const note = validate(() => field(input.note, 'Reference', 150, false));
        const payment = { id: requestId, amountPaise, note, date: dateToday() };
        invoice.payments.push(payment);
        save(customers, invoices);
        return json(res, 201, invoice);
    }
    if (pathname === '/api/payments/reverse' || pathname === '/api/invoices/void') {
        const invoice = invoices.find((record) => record.id === input.invoiceId);
        if (!invoice) fail(404, 'Invoice not found.');
        const reason = validate(() => field(input.reason, 'Reason', 250));
        if (pathname === '/api/payments/reverse') {
            const payment = invoice.payments.find((record) => record.id === input.paymentId);
            if (!payment) fail(404, 'Payment not found.');
            if (payment.reversal) return json(res, 200, invoice);
            payment.reversal = { date: dateToday(), reason };
        } else {
            if (invoice.voided) return json(res, 200, invoice);
            if (balances(invoice).paidPaise) fail(400, 'Reverse the recorded payments before voiding the invoice.');
            invoice.voided = { date: dateToday(), reason };
        }
        save(customers, invoices);
        return json(res, 200, invoice);
    }
    fail(404, 'Page not found.');
}

createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; object-src 'none'");
    try {
        const pathname = new URL(req.url, origin).pathname;
        if (pathname.startsWith('/api/')) return await api(req, res, pathname);
        if (req.method !== 'GET' && req.method !== 'HEAD') fail(405, 'Method not allowed.');
        const relative = pathname.startsWith('/assets/') ? pathname.slice(1) : 'index.html';
        const file = resolve(dist, relative);
        if (!file.startsWith(dist + sep) || !statSync(file, { throwIfNoEntry: false })?.isFile()) fail(404, 'Page not found.');
        res.writeHead(200, {
            'Content-Type': mime[extname(file)] || 'application/octet-stream',
            'Cache-Control': relative === 'index.html' ? 'no-cache' : 'public, max-age=31536000, immutable'
        });
        if (req.method === 'HEAD') return res.end();
        createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (error) {
        if (res.destroyed) return;
        if (!error.status) console.error(error);
        json(res, error.status || 500, { error: error.status ? error.message : 'Something went wrong. Please try again.' });
    }
}).listen(port, process.env.BILLING_HOST || '127.0.0.1', () => console.log('Voice-to-Bill listening for ' + origin.origin));
