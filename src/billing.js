export const money = (amount) => new Intl.NumberFormat('en-IN', {
    style: 'currency', currency: 'INR', maximumFractionDigits: 2
}).format(amount);

export function dateToday() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', dateStyle: 'short' }).format(new Date());
}

export function dateInDays(date, days) {
    const value = new Date(date + 'T00:00:00Z');
    value.setUTCDate(value.getUTCDate() + days);
    return value.toISOString().slice(0, 10);
}

export function field(value, label, max, required = true) {
    const result = typeof value === 'string' ? value.trim() : '';
    if (required && !result) throw new Error(label + ' is required.');
    if (result.length > max) throw new Error(label + ' is too long.');
    return result;
}

function gstNumber(value) {
    const gstin = field(value, 'GSTIN', 15, false).toUpperCase();
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(gstin)) {
        throw new Error('Enter a 15-character GSTIN in the correct format.');
    }
    return gstin;
}

export function validateBusiness(data) {
    return { name: field(data.name, 'Business name', 150), address: field(data.address, 'Business address', 500), gstin: gstNumber(data.gstin) };
}

export function validateCustomer(data) {
    const email = field(data.email, 'Email', 254, false);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Enter a valid email address.');
    return {
        name: field(data.name, 'Customer name', 150),
        address: field(data.address, 'Billing address', 500, false),
        gstin: gstNumber(data.gstin), email,
        phone: field(data.phone, 'Phone', 40, false)
    };
}

function numeric(value, label, min, max) {
    const number = typeof value === 'number' || (typeof value === 'string' && value.trim()) ? Number(value) : NaN;
    if (!Number.isFinite(number) || number < min || number > max) {
        throw new Error(label + ' must be between ' + min + ' and ' + max + '.');
    }
    return number;
}

export function amountInPaise(value, label = 'Payment amount') {
    if (!/^\d+(?:\.\d{1,2})?$/.test(String(value))) throw new Error(label + ' must have at most two decimal places.');
    return Math.round(numeric(value, label, 0.01, 1e10) * 100);
}

export function parseTransaction(text) {
    const customer = text.match(/\bto\s+(.+?)(?=\s+(?:at|for|with)\b|$)/iu);
    const item = text.match(/\b(\d+(?:\.\d+)?)\s+(.+?)(?=\s+(?:to|at|for|with)\b|$)/iu);
    const price = text.match(/\b(?:at|for)\s+(?:(?:₹|Rs\.?|INR)\s*)?(\d[\d,]*(?:\.\d+)?)/iu);
    const gst = text.match(/\b(\d+(?:\.\d+)?)\s*(?:percent|%)\s*GST\b/iu);
    return {
        customerName: customer?.[1]?.trim() ?? '',
        productName: item?.[2]?.trim() ?? '',
        quantity: item?.[1] ?? '',
        unitPrice: price?.[1]?.replaceAll(',', '') ?? '',
        gstPercentage: gst?.[1] ?? ''
    };
}

export function invoiceDraft(data) {
    if (!Array.isArray(data.items) || !data.items.length || data.items.length > 50) throw new Error('Add 1 to 50 invoice items.');
    const items = data.items.map((item) => {
        const productName = field(item.productName, 'Item name', 150);
        const quantity = numeric(item.quantity, 'Quantity', 0.001, 1000000);
        const unitPricePaise = amountInPaise(item.unitPrice, 'Unit price');
        const gstPercentage = numeric(item.gstPercentage, 'Tax rate', 0, 100);
        const subtotalPaise = Math.round(quantity * unitPricePaise);
        const gstPaise = Math.round(subtotalPaise * gstPercentage / 100);
        return { productName, quantity, unitPrice: unitPricePaise / 100, gstPercentage, subtotalPaise, gstPaise };
    });
    const subtotalPaise = items.reduce((total, item) => total + item.subtotalPaise, 0);
    const gstPaise = items.reduce((total, item) => total + item.gstPaise, 0);
    const totalPaise = subtotalPaise + gstPaise;
    if (!Number.isSafeInteger(totalPaise) || totalPaise <= 0 || totalPaise > 1e12) throw new Error('Invoice total is outside the supported range.');
    return { items, subtotalPaise, gstPaise, totalPaise, totalAmount: totalPaise / 100, gstAmount: gstPaise / 100 };
}

export function balances(invoice) {
    if (invoice.voided) return { paidPaise: 0, outstandingPaise: 0, status: 'Void' };
    const paidPaise = invoice.payments.reduce((sum, payment) => sum + (payment.reversal ? 0 : payment.amountPaise), 0);
    const outstandingPaise = invoice.totalPaise - paidPaise;
    const status = outstandingPaise === 0 ? 'Paid' : invoice.dueDate < dateToday() ? 'Overdue' : paidPaise ? 'Partially paid' : 'Unpaid';
    return { paidPaise, outstandingPaise, status };
}
