import { Link } from 'react-router-dom';
import { balances, dateInDays, dateToday, money } from '../billing.js';

export default function Dashboard({ workspace }) {
    const totals = workspace.invoices.reduce((total, invoice) => {
        if (invoice.voided) return total;
        const balance = balances(invoice);
        return { billed: total.billed + invoice.totalPaise, paid: total.paid + balance.paidPaise, outstanding: total.outstanding + balance.outstandingPaise };
    }, { billed: 0, paid: 0, outstanding: 0 });
    const today = dateToday();
    const through = dateInDays(today, 7);
    const followUp = workspace.invoices
        .filter((invoice) => invoice.dueDate <= through && balances(invoice).outstandingPaise > 0)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

    function downloadLegacy() {
        const previous = localStorage.getItem('v2b_invoices');
        if (!previous) return;
        const url = URL.createObjectURL(new Blob([previous], { type: 'application/json' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = 'voice-to-bill-legacy-invoices.json';
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    let hasLegacy = false;
    try { hasLegacy = !!localStorage.getItem('v2b_invoices'); } catch { /* Browser storage can be disabled. */ }

    return <section className="stack">
        <div className="page-title"><div><h1>Billing overview</h1><p>{workspace.business.name}</p></div><Link className="button" to="/voice-billing">New invoice</Link></div>
        <div className="metrics">{[['Total billed', totals.billed], ['Payments recorded', totals.paid], ['Outstanding', totals.outstanding]].map(([label, value]) =>
            <div className="panel" key={label}><p>{label}</p><h2>{money(value / 100)}</h2></div>)}</div>
        {workspace.draft && <div className="panel page-title"><div><h2>Saved invoice draft</h2><p>Continue where you left off.</p></div>
            <Link className="button secondary" to="/voice-billing?draft=1">Resume draft</Link></div>}
        <div className="panel stack"><h2>Payment follow-up</h2><p>Open balances overdue or due in the next seven days.</p>
            {followUp.length ? <div className="scroll"><table><thead><tr><th>Invoice</th><th>Customer</th><th>Due</th><th>Outstanding</th></tr></thead>
                <tbody>{followUp.map((invoice) => <tr key={invoice.id}>
                    <td><Link to={'/invoices/' + invoice.id}>{invoice.number}</Link></td><td>{invoice.customerName}</td>
                    <td>{invoice.dueDate}{invoice.dueDate < today ? ' · Overdue' : invoice.dueDate === today ? ' · Today' : ''}</td>
                    <td>{money(balances(invoice).outstandingPaise / 100)}</td>
                </tr>)}</tbody></table></div> : <p>No invoices need follow-up this week.</p>}
        </div>
        <div className="panel stack"><h2>Recent invoices</h2>
            {workspace.invoices.length ? <ul className="records">{workspace.invoices.slice(0, 8).map((invoice) =>
                <li key={invoice.id}><Link to={'/invoices/' + invoice.id}>{invoice.number}</Link> · {invoice.customerName} · {money(invoice.totalAmount)} · {balances(invoice).status}</li>
            )}</ul> : <p>Add a customer or create a walk-in invoice to get started.</p>}
            <div className="actions"><Link to="/customers">Customer directory</Link><Link to="/invoices">All invoices</Link></div>
        </div>
        {hasLegacy && <div className="panel stack"><h2>Previous demo invoices</h2><p>Export the records stored in this browser for reconciliation. These records do not include verified payment history.</p>
            <button className="secondary fit" onClick={downloadLegacy}>Download legacy records</button></div>}
    </section>;
}
