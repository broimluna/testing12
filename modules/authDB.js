import sqlite3 from 'sqlite3';
import { open } from 'sqlite';
import bcrypt from 'bcrypt';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ../db folder (server/db)
const DB_DIR = path.join(__dirname, '..', 'db');
const DB_FILE = path.join(DB_DIR, 'auth.sqlite');

if (!fs.existsSync(DB_DIR)) {
    fs.mkdirSync(DB_DIR, { recursive: true });
    console.log('[authDB] Created DB dir:', DB_DIR);
}

const SALT_ROUNDS = 10;
let dbPromise = null;

export function getDB() {
    if (!dbPromise) {
        dbPromise = open({
            filename: DB_FILE,
            driver: sqlite3.Database
        }).catch(e => {
            console.error('[authDB] Open failed', e);
            throw e;
        });
    }
    return dbPromise;
}

export async function initAuthSchema() {
    const db = await getDB();
    await db.exec(`
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );
    `);
}

export async function registerUser(username, password) {
    const db = await getDB();
    const hash = await bcrypt.hash(password, SALT_ROUNDS);
    try {
        const res = await db.run(
            'INSERT INTO users (username, password_hash) VALUES (?,?)',
            username, hash
        );
        return { success: true, userId: res.lastID };
    } catch (e) {
        if (e.message.includes('UNIQUE')) return { success: false, reason: 'Username taken' };
        return { success: false, reason: 'DB error' };
    }
}

export async function authenticate(username, password) {
    const db = await getDB();
    const row = await db.get('SELECT id, password_hash FROM users WHERE username = ?', username);
    if (!row) return { success: false, reason: 'Invalid credentials' };
    const ok = await bcrypt.compare(password, row.password_hash);
    if (!ok) return { success: false, reason: 'Invalid credentials' };
    return { success: true, userId: row.id };
}