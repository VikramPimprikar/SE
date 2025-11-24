const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(__dirname, 'bank.db');

const db = new sqlite3.Database(dbPath, (err) => {
    if (err) {
        console.error('Error opening database', err.message);
    } else {
        console.log('Connected to the SQLite database.');
        initDb();
    }
});

function initDb() {
    db.serialize(() => {
        // Users Table
        db.run(`CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password TEXT NOT NULL,
            balance REAL DEFAULT 0,
            account_number TEXT UNIQUE,
            kyc_status TEXT DEFAULT 'pending', -- pending, approved, rejected
            credit_score INTEGER DEFAULT 700,
            kyc_status TEXT DEFAULT 'pending', -- pending, approved, rejected
            credit_score INTEGER DEFAULT 700,
            phone TEXT,
            role TEXT DEFAULT 'user' -- user, admin
        )`);

        // Add new columns to users if they don't exist (idempotent-ish)
        db.run(`ALTER TABLE users ADD COLUMN credit_score INTEGER DEFAULT 700`, (err) => { });
        db.run(`ALTER TABLE users ADD COLUMN credit_score INTEGER DEFAULT 700`, (err) => { });
        db.run(`ALTER TABLE users ADD COLUMN phone TEXT`, (err) => { });
        db.run(`ALTER TABLE users ADD COLUMN role TEXT DEFAULT 'user'`, (err) => { });
        db.run(`ALTER TABLE users ADD COLUMN transaction_password TEXT`, (err) => { });

        // Transactions Table
        db.run(`CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            type TEXT, -- credit, debit
            amount REAL,
            description TEXT,
            category TEXT DEFAULT 'General',
            date DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);

        db.run(`ALTER TABLE transactions ADD COLUMN category TEXT DEFAULT 'General'`, (err) => { });

        // Loans Table
        db.run(`CREATE TABLE IF NOT EXISTS loans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            amount REAL,
            reason TEXT,
            status TEXT DEFAULT 'pending', -- pending, approved, rejected
            date DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);

        // KYC Documents Table
        db.run(`CREATE TABLE IF NOT EXISTS kyc_documents (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            filename TEXT,
            path TEXT,
            uploaded_at DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);

        // Beneficiaries Table
        db.run(`CREATE TABLE IF NOT EXISTS beneficiaries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            name TEXT NOT NULL,
            account_number TEXT NOT NULL,
            bank_name TEXT,
            ifsc TEXT,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);

        // Bills Table
        db.run(`CREATE TABLE IF NOT EXISTS bills (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            biller_name TEXT NOT NULL,
            amount REAL NOT NULL,
            due_date DATE NOT NULL,
            status TEXT DEFAULT 'unpaid', -- unpaid, paid
            category TEXT, -- electricity, internet, etc.
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);

        // Notifications Table
        db.run(`CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            message TEXT NOT NULL,
            is_read BOOLEAN DEFAULT 0,
            date DATETIME DEFAULT CURRENT_TIMESTAMP,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);

        // Scheduled Transfers Table
        db.run(`CREATE TABLE IF NOT EXISTS scheduled_transfers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER,
            recipient_account TEXT NOT NULL,
            amount REAL NOT NULL,
            frequency TEXT NOT NULL, -- daily, weekly, monthly
            next_execution_date DATE NOT NULL,
            active BOOLEAN DEFAULT 1,
            FOREIGN KEY(user_id) REFERENCES users(id)
        )`);
    });
}

module.exports = db;
