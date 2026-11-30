import { useState } from 'react';
import { Link } from 'react-router-dom';
import { balances, money } from '../billing.js';

const empty = { name: '', email: '', phone: '', address: '', gstin: '' };

export function CustomerForm({ initial = empty, onSave, onCancel }) {
    const [form, setForm] = useState(initial);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);

    async function submit(event) {
        event.preventDefault();
        setBusy(true);
        setError('');
        try { await onSave(form); }
        catch (err) { setError(err.message); }
        finally { setBusy(false); }
    }

    return <form className="panel stack" onSubmit={submit}>
        <h2>{initial.id ? 'Edit customer' : 'New customer'}</h2>
        <div className="fields">
            {[
                ['name', 'Customer name', 'text', 150], ['email', 'Email', 'email', 254],
                ['phone', 'Phone', 'tel', 40], ['gstin', 'GSTIN', 'text', 15]
            ].map(([key, label, type, maxLength]) => <label key={key}>{label}
                <input type={type} maxLength={maxLength} required={key === 'name'} value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
            </label>)}
        </div>
        <label>Billing address<textarea maxLength={500} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <div className="actions"><button disabled={busy}>{busy ? 'Saving…' : 'Save customer'}</button>
            <button type="button" className="secondary" disabled={busy} onClick={onCancel}>Cancel</button></div>
    </form>;
}

export default function Customers({ workspace, saveCustomer, mutate }) {
    const [query, setQuery] = useState('');
    const [showArchived, setShowArchived] = useState(false);
    const [selected, setSelected] = useState('');
    const [editing, setEditing] = useState(null);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const normalized = query.trim().toLowerCase();
    const matches = workspace.customers.filter((customer) => (showArchived || !customer.archived) &&
        [customer.name, customer.email, customer.phone, customer.gstin].some((value) => value.toLowerCase().includes(normalized)));
    const customer = workspace.customers.find((record) => record.id === selected);
    const invoices = workspace.invoices.filter((invoice) => invoice.customerId === selected);
    const balance = invoices.reduce((sum, invoice) => sum + balances(invoice).outstandingPaise, 0);

    async function toggleArchive() {
        setBusy(true);
        setError('');
        try { await mutate('/api/customers/archive', { id: customer.id, archived: !customer.archived }); }
        catch (err) { setError(err.message); }
        finally { setBusy(false); }
    }

    return <section className="stack">
        <div className="page-title"><div><h1>Customers</h1><p>Find customer details, billing history, and balances.</p></div>
            <button onClick={() => setEditing(empty)}>New customer</button></div>
        {editing && <CustomerForm key={editing.id ?? 'new'} initial={editing} onCancel={() => setEditing(null)} onSave={async (data) => {
            const saved = await saveCustomer(data);
            setSelected(saved.id);
            setEditing(null);
        }} />}
        <div className="split">
            <div className="panel stack">
                <label>Search customers<input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name, email, phone, or GSTIN" /></label>
                <label className="check"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Include archived</label>
                {matches.length ? <ul className="records">{matches.map((record) => <li key={record.id}>
                    <button className={selected === record.id ? '' : 'secondary'} onClick={() => { setSelected(record.id); setError(''); }}>
                        {record.name}{record.archived ? ' · Archived' : ''}
                    </button>
                </li>)}</ul> : <p>No customers match your search.</p>}
            </div>
            <div className="panel stack">
                {customer ? <>
                    <h2>{customer.name}</h2>
                    <p>{customer.email || 'No email'} · {customer.phone || 'No phone'}</p>
                    {customer.address && <p className="address">{customer.address}</p>}
                    {customer.gstin && <p>GSTIN {customer.gstin}</p>}
                    <div className="actions">
                        {!customer.archived && <Link className="button" to={'/voice-billing?customer=' + customer.id}>New invoice</Link>}
                        <button className="secondary" onClick={() => setEditing(customer)}>Edit</button>
                        <button className="secondary" disabled={busy} onClick={toggleArchive}>{customer.archived ? 'Restore' : 'Archive'}</button>
                    </div>
                    {error && <p role="alert" className="error">{error}</p>}
                    <h3>Outstanding {money(balance / 100)}</h3>
                    <h3>Invoice history</h3>
                    {invoices.length ? <ul className="records">{invoices.map((invoice) => <li key={invoice.id}><Link to={'/invoices/' + invoice.id}>
                        {invoice.number} · {invoice.date} · {money(invoice.totalAmount)} · {balances(invoice).status}
                    </Link></li>)}</ul> : <p>No invoices for this customer yet.</p>}
                </> : <p>Select a customer to see their details.</p>}
            </div>
        </div>
    </section>;
}
