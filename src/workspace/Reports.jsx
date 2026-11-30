import { Link } from 'react-router-dom';
import { balances, money } from '../billing.js';

export default function Reports({ workspace }) {
    const customers = new Map(workspace.customers.map((customer) => [customer.id, customer.name]));
    const totals = new Map();
    const monthly = new Map();
    const issued = workspace.invoices.filter((invoice) => !invoice.voided);
    for (const invoice of issued) {
        const customer = totals.get(invoice.customerId) ?? { billed: 0, outstanding: 0 };
        customer.billed += invoice.totalPaise;
        customer.outstanding += balances(invoice).outstandingPaise;
        totals.set(invoice.customerId, customer);
        const month = invoice.date.slice(0, 7);
        monthly.set(month, (monthly.get(month) ?? 0) + invoice.gstPaise);
    }
    const overdue = workspace.invoices.filter((invoice) => balances(invoice).status === 'Overdue');

    function exportTaxRegister() {
        const records = issued.map((invoice) => [invoice.number, invoice.date, invoice.customer?.gstin ?? '',
            (invoice.subtotalPaise / 100).toFixed(2), (invoice.gstPaise / 100).toFixed(2), invoice.totalAmount.toFixed(2)].join(','));
        const csv = ['Invoice,Issued,GSTIN,Subtotal (INR),Tax (INR),Total (INR)', ...records].join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = 'invoice-tax-register.csv';
        anchor.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    return <section className="stack">
        <div className="page-title"><div><h1>Reports</h1><p>Customer balances, overdue invoices, and tax recorded on issued invoices.</p></div></div>
        <div className="panel stack"><h2>Customer totals</h2>
            {totals.size ? <div className="scroll"><table><thead><tr><th>Customer</th><th>Billed</th><th>Outstanding</th></tr></thead>
                <tbody>{[...totals].map(([id, value]) => <tr key={id ?? 'walk-in'}><td>{customers.get(id) || 'Walk-in Customer'}</td>
                    <td>{money(value.billed / 100)}</td><td>{money(value.outstanding / 100)}</td></tr>)}</tbody></table></div> : <p>Issue an invoice to see customer totals.</p>}
        </div>
        <div className="panel stack"><h2>Overdue invoices</h2>
            {overdue.length ? <ul className="records">{overdue.map((invoice) => <li key={invoice.id}><Link to={'/invoices/' + invoice.id}>{invoice.number}</Link>
                {' · ' + invoice.customerName + ' · ' + money(balances(invoice).outstandingPaise / 100)}</li>)}</ul> : <p>No overdue invoices.</p>}
        </div>
        <div className="panel stack"><h2>Invoice tax register</h2><p>These figures reflect the tax rates entered on invoices. Use this register for internal reconciliation.</p>
            <ul className="records">{[...monthly].sort(([a], [b]) => b.localeCompare(a)).map(([month, tax]) => <li key={month}>{month} · {money(tax / 100)}</li>)}</ul>
            <button className="secondary fit" disabled={!monthly.size} onClick={exportTaxRegister}>Download CSV</button>
        </div>
    </section>;
}
