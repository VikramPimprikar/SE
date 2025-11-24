const db = require('./database');
const bcrypt = require('bcryptjs');

const createAdmin = () => {
    const name = 'Bank Admin';
    const email = 'admin@bank.com';
    const password = 'admin'; // Simple password for demo
    const hashedPassword = bcrypt.hashSync(password, 8);
    const accountNumber = 'ADMIN001';

    db.get(`SELECT * FROM users WHERE email = ?`, [email], (err, user) => {
        if (err) {
            console.error('Error checking user:', err.message);
            return;
        }

        if (user) {
            // Update existing to admin
            db.run(`UPDATE users SET role = 'admin', password = ? WHERE email = ?`, [hashedPassword, email], (err) => {
                if (err) console.error('Error updating admin:', err.message);
                else console.log('Existing user updated to Admin. Login: admin@bank.com / admin');
            });
        } else {
            // Create new admin
            db.run(`INSERT INTO users (name, email, password, account_number, balance, role, kyc_status) VALUES (?, ?, ?, ?, ?, ?, ?)`,
                [name, email, hashedPassword, accountNumber, 1000000, 'admin', 'approved'],
                (err) => {
                    if (err) console.error('Error creating admin:', err.message);
                    else console.log('Admin user created. Login: admin@bank.com / admin');
                });
        }
    });
};

// Wait for DB to initialize
setTimeout(createAdmin, 1000);
