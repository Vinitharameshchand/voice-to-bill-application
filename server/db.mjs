import { createClient } from '@libsql/client';
import { pathToFileURL } from 'node:url';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const schema = `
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
    CREATE TABLE IF NOT EXISTS login_attempts (
        key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS login_attempts_expiry ON login_attempts(expires);
`;

let connection;

async function initialize() {
    const url = process.env.TURSO_DATABASE_URL;
    const authToken = process.env.TURSO_AUTH_TOKEN;
    if ((process.env.VERCEL || url) && (!url || !authToken || !/^(libsql|https):\/\//.test(url))) {
        throw new Error('Configure TURSO_DATABASE_URL and TURSO_AUTH_TOKEN for hosted storage.');
    }
    const client = createClient({
        url: url ? url.replace(/^libsql:/, 'https:') : pathToFileURL(process.env.BILLING_DB || 'billing.sqlite').href,
        authToken
    });
    try {
        if (!url) await client.executeMultiple('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
        await client.batch(schema.split(';').map((statement) => statement.trim()).filter(Boolean), 'write');
        return client;
    } catch (error) {
        client.close();
        throw error;
    }
}

export function database() {
    connection ??= initialize().catch((error) => {
        connection = undefined;
        throw error;
    });
    return connection;
}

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
