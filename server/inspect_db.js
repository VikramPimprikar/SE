const sqlite3 = require('sqlite3').verbose();
const path = require('path');

const dbPath = path.resolve(__dirname, 'bank.db');
const db = new sqlite3.Database(dbPath);

db.serialize(() => {
    console.log("\n--- USERS ---");
    db.all("SELECT id, name, email, balance, role, kyc_status FROM users", (err, rows) => {
        if (err) console.error(err);
        else console.log(JSON.stringify(rows, null, 2));
    });

    console.log("\n--- LOANS ---");
    db.all("SELECT id, user_id, amount, status, date FROM loans", (err, rows) => {
        if (err) console.error(err);
        else console.log(JSON.stringify(rows, null, 2));
    });

    console.log("\n--- TRANSACTIONS (Last 5) ---");
    db.all("SELECT id, user_id, type, amount, description, date FROM transactions ORDER BY date DESC LIMIT 5", (err, rows) => {
        if (err) console.error(err);
        else console.log(JSON.stringify(rows, null, 2));
    });
});

db.close();
