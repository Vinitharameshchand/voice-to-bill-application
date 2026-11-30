import { database, hashPassword } from './db.mjs';
import { validateBusiness } from '../src/billing.js';

const [email, name, address, gstin = ''] = process.argv.slice(2);
const password = process.env.BILLING_ACCOUNT_PASSWORD;
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length < 12 || password.length > 256) {
    throw new Error('Supply email, business name, address and optional GSTIN. Set BILLING_ACCOUNT_PASSWORD to a 12–256 character password.');
}
const business = validateBusiness({ name, address, gstin });
const db = await database();
try {
    await db.execute({
        sql: 'INSERT INTO accounts(email, password, business) VALUES (?, ?, ?)',
        args: [email.toLowerCase(), hashPassword(password), JSON.stringify(business)]
    });
} finally { db.close(); }
console.log('Account created for ' + email.toLowerCase());
