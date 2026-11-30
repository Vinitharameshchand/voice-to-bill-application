import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const db = new DatabaseSync(process.env.BILLING_DB || 'billing.sqlite');
db.exec(`
    PRAGMA foreign_keys = ON;
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS accounts (
        id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL,
        business TEXT NOT NULL, customers TEXT NOT NULL DEFAULT '[]',
        invoices TEXT NOT NULL DEFAULT '[]', sequence INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id),
        expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS billing_drafts (
        account_id INTEGER PRIMARY KEY REFERENCES accounts(id),
        version TEXT NOT NULL,
        content TEXT NOT NULL
    );
`);

export function hashPassword(password, salt = randomBytes(16).toString('hex')) {
    return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}

export function matchesPassword(password, stored) {
    if (!stored) {
        hashPassword(password);
        return false;
    }
    return timingSafeEqual(Buffer.from(hashPassword(password, stored.split(':')[0])), Buffer.from(stored));
}

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');
