# Voice-to-Bill

Voice-to-Bill is a billing workspace for businesses that issue INR invoices and record payments received outside the app. Staff can work from a typed transaction, a pasted transcript, or browser speech recognition.

## Run the app

Use Node.js 24 LTS and run commands from this directory.

```powershell
npm ci
npm run build
$env:BILLING_ACCOUNT_PASSWORD = Read-Host "Enter an initial password (12 or more characters)" -MaskInput
npm run account -- owner@example.com "Example Business" "Your billing address"
Remove-Item Env:BILLING_ACCOUNT_PASSWORD
npm start
```

Open [http://localhost:3000](http://localhost:3000) and sign in. The account command accepts an optional GSTIN after the address. Provision each business with its own account. The current release has one login per business. The Vite preview command serves the frontend only. Use `npm start` for the full experience.

## Customer workflow

1. Open **Customers** and add a customer, or select **Walk-in Customer** when creating an invoice.
2. Open **New invoice**. Enter line items manually or use **Fill from voice or transcript** as a starting point. Check the selected customer, price, quantity, tax rate, and payment terms.
3. Review and issue the invoice. Open it again from the invoice register or the customer's history. Choose **Print or save PDF** to share it through your usual channel.
4. On the invoice, record actual payments and optional references. Customer balances and overdue reports update as payments are recorded.
5. Use **Reports** to download the internal invoice tax register.

Search by name, email, phone, or GSTIN while billing. Use **Save draft** to keep one unfinished invoice per business and **Resume draft** from Overview to reopen it. For repeat orders, use **Copy to new invoice** on an issued invoice and check its items and terms before issuing.

**Payment follow-up** on Overview lists overdue invoices and invoices due within seven days. Open a balance and use **Copy payment reminder** to paste it into your usual messaging app.

The invoice detail view lets staff reverse a mistaken payment record or void an invoice with no active payments. Both actions require a reason and retain the original record.

Previous browser-only demo records can be downloaded from **Overview** in the browser and origin where they were created. Reconcile them against original documents before entering opening balances. Their payment status and customer identity cannot be inferred reliably.

## Hosting and launch checks

### Vercel

Import the application repository with the Vite preset and Node.js 24. The repository's Vercel configuration serves the built frontend and routes the billing API to a Node function. Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in the Production environment using a private Turso database. Use separate credentials if enabling Preview deployments. The app uses Vercel's environment URL by default. Set `BILLING_ORIGIN` to the exact HTTPS origin if users sign in through a custom domain.

Provision the first business account from a trusted workstation with those database variables available to the account command. Use the masked password prompt from the local setup instructions. The account command targets the remote database whenever `TURSO_DATABASE_URL` is set. Keep the database token and first account password out of Git. Verify `/api/healthz`, sign-in, and an invoice workflow with a dedicated test business before inviting customers. Local demo records are stored separately.

### Self-hosted Node

- Build and run the Node server behind an HTTPS reverse proxy. Set `BILLING_ORIGIN` to the exact public HTTPS origin and use a persistent, private disk for `BILLING_DB` outside the web root. The default database is `billing.sqlite` in the working directory. The server listens on loopback by default. Deploy one application instance backed by this database.
- Configure backups with SQLite-aware tooling and test a restore. Confirm operational monitoring, account recovery, and retention arrangements before inviting customers. Keep account provisioning restricted to operators.
- Check speech recognition and PDF layout on the browsers you intend to support. Browser speech services may process audio remotely. Explain this before customers use dictation. Manual entry and pasted transcripts work without microphone access.
- The app records externally received payments. It does not collect money or send invoices. The tax register is for reconciliation. GST classification, statutory invoice formats, credit notes, filing, e-invoicing, Tally, and Power BI need separate implementation or sign-off before you advertise support.
- The standalone marketing website needs its demo buttons pointed to the hosted application before launch.

## Verify

```
npm run lint
npm run build
npm test
```
