import { useEffect, useState } from 'react';
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Dashboard from './workspace/Dashboard.jsx';
import Customers from './workspace/Customers.jsx';
import Billing from './workspace/Billing.jsx';
import { InvoiceDetail, InvoiceRegister } from './workspace/Invoices.jsx';
import Reports from './workspace/Reports.jsx';
import './workspace.css';

async function api(path, input) {
    const response = await fetch(path, input === undefined ? { cache: 'no-store' } : {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input)
    });
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.error || 'Request failed.'), { status: response.status });
    return data;
}

function SignIn({ onSignIn }) {
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');

    async function submit(event) {
        event.preventDefault();
        const input = Object.fromEntries(new FormData(event.currentTarget));
        setBusy(true);
        setError('');
        try {
            await api('/api/login', input);
            await onSignIn();
        } catch (err) { setError(err.message); }
        finally { setBusy(false); }
    }

    return <form className="panel stack sign-in" onSubmit={submit}>
        <h1>Sign in to Voice-to-Bill</h1><p>Manage customers, issue invoices, and record payments.</p>
        <label>Email<input required name="email" type="email" autoComplete="username" maxLength={254} /></label>
        <label>Password<input required name="password" type="password" autoComplete="current-password" maxLength={256} /></label>
        {error && <p role="alert" className="error">{error}</p>}
        <button disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>;
}

function Workspace({ workspace, onChange }) {
    const location = useLocation();
    const [error, setError] = useState('');
    const [signingOut, setSigningOut] = useState(false);

    async function mutate(path, input) {
        try {
            const record = await api(path, input);
            onChange((previous) => {
                if (!previous) return previous;
                if (path.startsWith('/api/drafts')) return { ...previous, draft: record };
                if (path.startsWith('/api/customers')) {
                    const exists = previous.customers.some((customer) => customer.id === record.id);
                    return { ...previous, customers: exists ? previous.customers.map((customer) => customer.id === record.id ? record : customer) : [record, ...previous.customers] };
                }
                if (path === '/api/invoices') {
                    if (previous.invoices.some((invoice) => invoice.id === record.id)) return previous;
                    return { ...previous, invoices: [record, ...previous.invoices], draft: previous.draft?.version === input.draftVersion ? null : previous.draft };
                }
                return { ...previous, invoices: previous.invoices.map((invoice) => invoice.id === record.id ? record : invoice) };
            });
            return record;
        } catch (err) {
            if (err.status === 401) onChange(null);
            throw err;
        }
    }
    const saveCustomer = (input) => mutate('/api/customers', input);

    async function logout() {
        setSigningOut(true);
        setError('');
        try { await api('/api/logout', {}); onChange(null); }
        catch (err) {
            if (err.status === 401) onChange(null);
            else setError(err.message);
        } finally { setSigningOut(false); }
    }

    return <>
        <header className="shell-header">
            <Link to="/dashboard">Voice-to-Bill</Link>
            <nav aria-label="Workspace">
                <NavLink to="/dashboard">Overview</NavLink><NavLink to="/customers">Customers</NavLink>
                <NavLink to="/voice-billing">New invoice</NavLink><NavLink to="/invoices">Invoices</NavLink>
                <NavLink to="/reports">Reports</NavLink>
                <button className="secondary" onClick={logout} disabled={signingOut}>{signingOut ? 'Signing out…' : 'Sign out'}</button>
            </nav>
        </header>
        <main>
            {error && <p className="error" role="alert">{error}</p>}
            <Routes>
                <Route path="/dashboard" element={<Dashboard workspace={workspace} />} />
                <Route path="/customers" element={<Customers workspace={workspace} saveCustomer={saveCustomer} mutate={mutate} />} />
                <Route path="/voice-billing" element={<Billing key={location.search} workspace={workspace} saveCustomer={saveCustomer} mutate={mutate} />} />
                <Route path="/invoices" element={<InvoiceRegister workspace={workspace} />} />
                <Route path="/invoices/:id" element={<InvoiceDetail key={location.pathname} workspace={workspace} mutate={mutate} />} />
                <Route path="/reports" element={<Reports workspace={workspace} />} />
                {['/analytics', '/gst-summary', '/risk-monitoring'].map((path) => <Route key={path} path={path} element={<Navigate to="/reports" replace />} />)}
                <Route path="*" element={<Navigate to="/dashboard" replace />} />
            </Routes>
        </main>
    </>;
}

export default function App() {
    const [workspace, setWorkspace] = useState(undefined);
    const [loadingError, setLoadingError] = useState('');

    useEffect(() => {
        let active = true;
        api('/api/workspace').then((value) => { if (active) setWorkspace(value); }).catch((err) => {
            if (!active) return;
            if (err.status === 401) setWorkspace(null);
            else setLoadingError('Could not open the workspace. Check your connection and reload.');
        });
        return () => { active = false; };
    }, []);

    if (loadingError) return <main><div className="panel stack"><p role="alert">{loadingError}</p><button className="fit" onClick={() => window.location.reload()}>Reload</button></div></main>;
    if (workspace === undefined) return <main><p role="status">Opening workspace…</p></main>;
    if (!workspace) return <main><SignIn onSignIn={async () => setWorkspace(await api('/api/workspace'))} /></main>;
    return <BrowserRouter><Workspace workspace={workspace} onChange={setWorkspace} /></BrowserRouter>;
}
