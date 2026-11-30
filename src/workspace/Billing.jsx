import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { invoiceDraft, money, parseTransaction } from '../billing.js';
import { CustomerForm } from './Customers.jsx';

const newItem = () => ({ key: crypto.randomUUID(), productName: '', quantity: '1', unitPrice: '', gstPercentage: '0' });

export default function Billing({ workspace, saveCustomer, mutate }) {
    const [params] = useSearchParams();
    const saved = params.has('draft') ? workspace.draft : null;
    const copied = workspace.invoices.find((invoice) => invoice.id === params.get('copy'));
    const copiedTerms = copied ? Math.round((Date.parse(copied.dueDate) - Date.parse(copied.date)) / 86400000) : 15;
    const [customerId, setCustomerId] = useState(saved?.customerId ?? (copied ? copied.customerId ?? 'walk-in' : params.get('customer') ?? ''));
    const [customerQuery, setCustomerQuery] = useState('');
    const [customerName, setCustomerName] = useState('');
    const [adding, setAdding] = useState(false);
    const [items, setItems] = useState(() => (saved?.items ?? copied?.items)?.map((item) => ({
        ...newItem(), productName: item.productName, quantity: String(item.quantity),
        unitPrice: String(item.unitPrice), gstPercentage: String(item.gstPercentage)
    })) ?? [newItem()]);
    const [dueDays, setDueDays] = useState(saved?.dueDays ?? String(copiedTerms));
    const [draftVersion, setDraftVersion] = useState(saved?.version ?? null);
    const [draftStatus, setDraftStatus] = useState('');
    const [savingDraft, setSavingDraft] = useState(false);
    const [transcript, setTranscript] = useState('');
    const [listening, setListening] = useState(false);
    const [review, setReview] = useState(false);
    const [busy, setBusy] = useState(false);
    const [issueUncertain, setIssueUncertain] = useState(false);
    const [error, setError] = useState('');
    const [voiceStatus, setVoiceStatus] = useState('');
    const requestId = useRef(null);
    const recognition = useRef(null);
    const navigate = useNavigate();
    const active = workspace.customers.filter((customer) => !customer.archived);

    useEffect(() => () => {
        if (recognition.current) {
            recognition.current.onend = null;
            recognition.current.onerror = null;
            recognition.current.onresult = null;
            recognition.current.abort();
        }
    }, []);

    function dictate() {
        const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!Recognition) {
            setVoiceStatus('Voice recognition is unavailable in this browser. Enter the transaction below.');
            return;
        }
        const session = new Recognition();
        session.lang = 'en-IN';
        session.onresult = (event) => {
            setTranscript(event.results[0][0].transcript);
            setVoiceStatus('Transcript captured. Fill the first item from it, then check the details.');
        };
        session.onerror = () => setVoiceStatus('Voice recognition could not finish. Try again or enter the transaction below.');
        session.onend = () => { setListening(false); recognition.current = null; };
        recognition.current = session;
        try { session.start(); setListening(true); setVoiceStatus('Listening…'); }
        catch { recognition.current = null; setVoiceStatus('Could not start the microphone. You can enter the transaction below.'); }
    }

    function useTranscript() {
        const { customerName: name, ...fields } = parseTransaction(transcript);
        const matches = active.filter((customer) => customer.name.toLowerCase() === name.toLowerCase());
        setCustomerName(name);
        setCustomerId(matches.length === 1 ? matches[0].id : '');
        setItems((previous) => previous.map((item, index) => index === 0 ? {
            ...item, ...Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== ''))
        } : item));
        setVoiceStatus('Check the customer, item, amount, and tax before reviewing.');
    }

    let draft;
    try { draft = invoiceDraft({ items }); } catch { /* Validation appears when the user requests review. */ }
    const selected = active.find((customer) => customer.id === customerId);
    const customerValid = selected || customerId === 'walk-in';
    const query = customerQuery.trim().toLowerCase();
    const shownCustomers = active.filter((customer) => customer.id === customerId ||
        [customer.name, customer.email, customer.phone, customer.gstin].some((value) => value.toLowerCase().includes(query)));

    async function saveDraft() {
        setSavingDraft(true);
        setError('');
        setDraftStatus('');
        try {
            const result = await mutate('/api/drafts', { version: draftVersion, customerId, dueDays, items });
            setDraftVersion(result.version);
            setDraftStatus('Draft saved. You can resume it from Overview.');
        } catch (err) { setError(err.message); }
        finally { setSavingDraft(false); }
    }

    async function discardDraft() {
        setSavingDraft(true);
        setError('');
        try {
            await mutate('/api/drafts/discard', { version: draftVersion });
            setDraftVersion(null);
            setDraftStatus('Saved copy removed. The current form is still open.');
        } catch (err) { setError(err.message); }
        finally { setSavingDraft(false); }
    }

    function openReview(event) {
        event.preventDefault();
        setError('');
        try {
            invoiceDraft({ items });
            if (!customerValid) throw new Error('Select an active customer or choose Walk-in Customer.');
            if (!dueDays || !Number.isInteger(Number(dueDays)) || Number(dueDays) < 0 || Number(dueDays) > 365) throw new Error('Enter payment terms from 0 to 365 days.');
            requestId.current ??= crypto.randomUUID();
            setReview(true);
        } catch (err) { setError(err.message); }
    }

    async function issue() {
        setBusy(true);
        setError('');
        try {
            const invoice = await mutate('/api/invoices', {
                requestId: requestId.current, customerId: selected?.id,
                walkIn: customerId === 'walk-in', items, dueDays: Number(dueDays), draftVersion
            });
            navigate('/invoices/' + invoice.id, { replace: true });
        } catch (err) {
            const uncertain = !err.status || err.status >= 500;
            setIssueUncertain(uncertain);
            setError(uncertain ? 'We could not confirm the result. Retry this same invoice to avoid issuing it twice.' : err.message);
        }
        finally { setBusy(false); }
    }

    return <section className="stack">
        <div className="page-title"><div><h1>New invoice</h1><p>Enter a sale or dictate it, then review before issuing.</p></div></div>
        {copied && <p>Copied items and terms from {copied.number}. Check current prices and customer details before issuing.</p>}
        {review ? <div className="panel stack">
            <h2>Review invoice</h2>
            <p>Bill to <strong>{selected?.name || 'Walk-in Customer'}</strong></p>
            {selected?.address && <p className="address">{selected.address}</p>}
            {selected?.gstin && <p>GSTIN {selected.gstin}</p>}
            <p>Payment due in {dueDays} days.</p>
            {draft?.items.map((item, index) => <p key={items[index].key}>{item.quantity} × {item.productName} at {money(item.unitPrice)} · {item.gstPercentage}% tax</p>)}
            <p>Subtotal {money(draft?.subtotalPaise / 100)} · Tax {money(draft?.gstAmount)}</p>
            <h3>Total {money(draft?.totalAmount)}</h3>
            {error && <p role="alert" className="error">{error}</p>}
            <div className="actions"><button disabled={busy} onClick={issue}>{busy ? 'Issuing…' : issueUncertain ? 'Retry invoice issuance' : 'Issue invoice'}</button>
                <button className="secondary" disabled={busy || issueUncertain} onClick={() => { requestId.current = null; setReview(false); setError(''); }}>Back to edit</button></div>
        </div> : <>
            <details className="panel">
                <summary>Fill from voice or transcript</summary>
                <div className="stack voice">
                    <p>Example: Sell 5 laptops to Arjun Technologies at ₹40,000 each with 18% GST.</p>
                    <label>Transcript<textarea value={transcript} onChange={(e) => setTranscript(e.target.value)} /></label>
                    <div className="actions"><button type="button" className="secondary" disabled={listening} onClick={dictate}>{listening ? 'Listening…' : 'Start microphone'}</button>
                        <button type="button" className="secondary" disabled={!transcript.trim() || listening} onClick={useTranscript}>Fill first item</button></div>
                    <p role="status">{voiceStatus}</p>
                </div>
            </details>
            {adding && <CustomerForm initial={{ name: customerName, address: '', gstin: '', email: '', phone: '' }}
                onCancel={() => setAdding(false)} onSave={async (data) => {
                    const customer = await saveCustomer(data);
                    setCustomerId(customer.id);
                    setAdding(false);
                }} />}
            <form className="panel stack" onSubmit={openReview}>
                {active.length > 0 && <label>Find a customer<input type="search" value={customerQuery} placeholder="Name, email, phone, or GSTIN" onChange={(e) => setCustomerQuery(e.target.value)} /></label>}
                <div className="fields">
                    <label>Bill to<select required value={customerValid ? customerId : ''} onChange={(e) => setCustomerId(e.target.value)}>
                        <option value="">Select a customer</option><option value="walk-in">Walk-in Customer</option>
                        {shownCustomers.map((customer) => <option value={customer.id} key={customer.id}>{customer.name}{customer.email ? ' · ' + customer.email : ''}</option>)}
                    </select></label>
                    <label>Payment terms (days)<input type="number" required min="0" max="365" step="1" value={dueDays} onChange={(e) => setDueDays(e.target.value)} /></label>
                </div>
                {query && !shownCustomers.length && <p>No customers match this search.</p>}
                {customerId && !customerValid && <p>The previous customer is unavailable. Choose an active customer.</p>}
                {customerName && !selected && <p>Heard customer name: {customerName}</p>}
                <button type="button" className="secondary fit" onClick={() => setAdding(true)}>Add customer</button>
                {items.map((item, index) => <fieldset key={item.key}><legend>Item {index + 1}</legend>
                    <div className="item-fields">
                        {[['productName', 'Description', 'text'], ['quantity', 'Quantity', 'number'], ['unitPrice', 'Unit price (₹)', 'number'], ['gstPercentage', 'Tax (%)', 'number']].map(([key, label, type]) => <label key={key}>{label}
                            <input required type={type} step={key === 'unitPrice' ? '0.01' : 'any'} maxLength={key === 'productName' ? 150 : undefined} value={item[key]}
                                onChange={(e) => setItems(items.map((record) => record.key === item.key ? { ...record, [key]: e.target.value } : record))} />
                        </label>)}
                    </div>
                    {items.length > 1 && <button type="button" className="secondary fit" onClick={() => setItems(items.filter((record) => record.key !== item.key))}>Remove item</button>}
                </fieldset>)}
                <div className="actions"><button type="button" className="secondary" disabled={items.length >= 50} onClick={() => setItems([...items, newItem()])}>Add another item</button></div>
                {draft && <h3>Total {money(draft.totalAmount)}</h3>}
                {error && <p role="alert" className="error">{error}</p>}
                {draftStatus && <p role="status">{draftStatus}</p>}
                <div className="actions">
                    <button disabled={adding || savingDraft}>Review invoice</button>
                    {workspace.draft && !draftVersion ? <Link to="/voice-billing?draft=1">Open saved draft</Link> :
                        <button type="button" className="secondary" disabled={savingDraft || adding} onClick={saveDraft}>{savingDraft ? 'Saving…' : 'Save draft'}</button>}
                    {draftVersion && <button type="button" className="secondary" disabled={savingDraft} onClick={discardDraft}>Remove saved copy</button>}
                </div>
            </form>
        </>}
    </section>;
}
