import { db, hashPassword } from './db.mjs';
import { validateBusiness } from '../src/billing.js';

const [email, name, address, gstin = ''] = process.argv.slice(2);
const password = process.env.BILLING_ACCOUNT_PASSWORD;
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length < 12 || password.length > 256) {
    throw new Error('Supply email, business name, address and optional GSTIN. Set BILLING_ACCOUNT_PASSWORD to a 12–256 character password.');
}
const business = validateBusiness({ name, address, gstin });
db.prepare('INSERT INTO accounts(email, password, business) VALUES (?, ?, ?)').run(
    email.toLowerCase(), hashPassword(password), JSON.stringify(business)
);
console.log('Account created for ' + email.toLowerCase());
