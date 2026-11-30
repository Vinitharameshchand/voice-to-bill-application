import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { balances, money } from '../billing.js';

export function InvoiceRegister({ workspace }) {
    const [query, setQuery] = useState('');
    const [status, setStatus] = useState('');
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const invoices = workspace.invoices.filter((invoice) =>
        (!status || balances(invoice).status === status) &&
        (!from || invoice.date >= from) && (!to || invoice.date <= to) &&
        (invoice.number + ' ' + invoice.customerName).toLowerCase().includes(query.trim().toLowerCase()));

    return <section className="stack">
        <div className="page-title"><div><h1>Invoices</h1><p>Find issued invoices and check their payment status.</p></div><Link className="button" to="/voice-billing">New invoice</Link></div>
        <div className="panel stack">
            <div className="item-fields">
                <label>Find invoice<input type="search" placeholder="Invoice number or customer" value={query} onChange={(e) => setQuery(e.target.value)} /></label>
                <label>Status<select value={status} onChange={(e) => setStatus(e.target.value)}>
                    {['', 'Unpaid', 'Partially paid', 'Paid', 'Overdue', 'Void'].map((value) => <option key={value} value={value}>{value || 'All statuses'}</option>)}
                </select></label>
                <label>From<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
                <label>To<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
            </div>
            {invoices.length ? <div className="scroll"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Issued</th><th>Total</th><th>Outstanding</th><th>Status</th></tr></thead>
                <tbody>{invoices.map((invoice) => {
                    const balance = balances(invoice);
                    return <tr key={invoice.id}><td><Link to={'/invoices/' + invoice.id}>{invoice.number}</Link></td><td>{invoice.customerName}</td><td>{invoice.date}</td>
                        <td>{money(invoice.totalAmount)}</td><td>{money(balance.outstandingPaise / 100)}</td><td>{balance.status}</td></tr>;
                })}</tbody></table></div> : <p>No invoices match these filters.</p>}
        </div>
    </section>;
}

function Correction({ label, onSubmit }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    async function submit(event) {
        event.preventDefault();
        const reason = new FormData(event.currentTarget).get('reason');
        setBusy(true);
        setError('');
        try { await onSubmit(reason); }
        catch (err) { setError(err.message); }
        finally { setBusy(false); }
    }
    return <details>
        <summary>{label}</summary>
        <form className="stack voice" onSubmit={submit}>
            <label>Reason<input required name="reason" maxLength={250} /></label>
            <button className="secondary fit" disabled={busy}>{busy ? 'Saving…' : 'Confirm ' + label.toLowerCase()}</button>
            {error && <p role="alert" className="error">{error}</p>}
        </form>
    </details>;
}

export function InvoiceDetail({ workspace, mutate }) {
    const { id } = useParams();
    const invoice = workspace.invoices.find((record) => record.id === id);
    const [amount, setAmount] = useState('');
    const [note, setNote] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [request, setRequest] = useState(null);
    const [reminderStatus, setReminderStatus] = useState('');
    if (!invoice) return <div className="panel stack"><h1>Invoice unavailable</h1><Link to="/invoices">Back to invoices</Link></div>;
    const balance = balances(invoice);

    async function copyReminder() {
        const reminder = [
            'Hello ' + invoice.customerName + ',',
            'Invoice ' + invoice.number + ' from ' + invoice.business.name + ' has an outstanding balance of ' +
                money(balance.outstandingPaise / 100) + '. The payment due date is ' + invoice.dueDate + '.',
            'Please let us know if you need a copy of the invoice. Thank you.'
        ].join('\n\n');
        try {
            await navigator.clipboard.writeText(reminder);
            setReminderStatus('Reminder copied. You can paste it into your usual messaging app.');
        } catch { setReminderStatus('Could not copy the reminder. Check your browser’s clipboard access.'); }
    }

    async function pay(event) {
        event.preventDefault();
        setBusy(true);
        setError('');
        const pending = request ?? { invoiceId: id, amount, note, requestId: crypto.randomUUID() };
        setRequest(pending);
        try {
            await mutate('/api/payments', pending);
            setAmount('');
            setNote('');
            setRequest(null);
        } catch (err) {
            if (err.status >= 400 && err.status < 500) setRequest(null);
            setError(err.message);
        } finally { setBusy(false); }
    }

    return <section className="stack">
        <div className="actions no-print"><Link to="/invoices">← Invoice register</Link><button onClick={() => window.print()}>Print or save PDF</button>
            <Link className="button secondary" to={'/voice-billing?copy=' + invoice.id}>Copy to new invoice</Link></div>
        <article className="panel stack invoice-paper">
            <div className="page-title"><div><h1>Invoice {invoice.number}</h1><p>Issued {invoice.date} · Due {invoice.dueDate}</p></div><strong>{money(invoice.totalAmount)}</strong></div>
            {invoice.voided && <p className="error"><strong>Void</strong> · {invoice.voided.date} · {invoice.voided.reason}</p>}
            <div className="fields">
                <div><h3>From</h3><p>{invoice.business.name}</p><p className="address">{invoice.business.address}</p>{invoice.business.gstin && <p>GSTIN {invoice.business.gstin}</p>}</div>
                <div><h3>Bill to</h3><p>{invoice.customerName}</p><p className="address">{invoice.customer?.address}</p>{invoice.customer?.gstin && <p>GSTIN {invoice.customer.gstin}</p>}</div>
            </div>
            <div className="scroll"><table><thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th><th>Tax</th><th>Amount</th></tr></thead>
                <tbody>{invoice.items.map((item, index) => <tr key={index}><td>{item.productName}</td><td>{item.quantity}</td><td>{money(item.unitPrice)}</td>
                    <td>{item.gstPercentage}%</td><td>{money((item.subtotalPaise + item.gstPaise) / 100)}</td></tr>)}</tbody></table></div>
            <dl className="totals"><div><dt>Subtotal</dt><dd>{money(invoice.subtotalPaise / 100)}</dd></div><div><dt>Tax</dt><dd>{money(invoice.gstAmount)}</dd></div>
                <div><dt>Total</dt><dd>{money(invoice.totalAmount)}</dd></div><div><dt>Paid</dt><dd>{money(balance.paidPaise / 100)}</dd></div>
                <div><dt>Outstanding</dt><dd>{money(balance.outstandingPaise / 100)}</dd></div></dl>
        </article>
        <div className="panel stack no-print">
            <h2>Payments · {balance.status}</h2>
            {balance.outstandingPaise > 0 && <button type="button" className="secondary fit" onClick={copyReminder}>Copy payment reminder</button>}
            {reminderStatus && <p role="status">{reminderStatus}</p>}
            {invoice.payments.length ? <ul className="records">{invoice.payments.map((payment) => <li className="stack" key={payment.id}>
                <p>{payment.date} · {money(payment.amountPaise / 100)}{payment.note ? ' · ' + payment.note : ''}</p>
                {payment.reversal ? <p>Reversed {payment.reversal.date} · {payment.reversal.reason}</p> :
                    <Correction label="Reverse payment record" onSubmit={(reason) => mutate('/api/payments/reverse', { invoiceId: id, paymentId: payment.id, reason })} />}
            </li>)}</ul> : <p>No payments recorded.</p>}
            {balance.outstandingPaise > 0 && <form className="stack" onSubmit={pay}>
                <div className="fields">
                    <label>Amount received (₹)<input required type="number" min="0.01" step="0.01" max={balance.outstandingPaise / 100} value={amount} disabled={busy || !!request} onChange={(e) => setAmount(e.target.value)} /></label>
                    <label>Payment reference (optional)<input maxLength={150} value={note} disabled={busy || !!request} onChange={(e) => setNote(e.target.value)} /></label>
                </div>
                <button className="fit" disabled={busy}>{busy ? 'Recording…' : request ? 'Retry payment recording' : 'Record payment'}</button>
            </form>}
            {error && <p role="alert" className="error">{error}</p>}
        </div>
        {!invoice.voided && !balance.paidPaise && <div className="panel no-print">
            <Correction label="Void invoice" onSubmit={(reason) => mutate('/api/invoices/void', { invoiceId: id, reason })} />
        </div>}
    </section>;
}
