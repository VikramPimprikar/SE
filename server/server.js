const express = require('express');
const cors = require('cors');
const db = require('./database');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = 5000;
const SECRET_KEY = 'supersecretkey'; // In production, use env var

app.use(cors());
app.use(express.json());
app.use('/uploads', express.static(path.join(__dirname, 'uploads')));

// Middleware to authenticate token
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.sendStatus(401);

    jwt.verify(token, SECRET_KEY, (err, user) => {
        if (err) return res.sendStatus(403);
        req.user = user;
        next();
    });
};

// Middleware to authenticate admin
const authenticateAdmin = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];

    if (!token) return res.sendStatus(401);

    jwt.verify(token, SECRET_KEY, (err, user) => {
        if (err) return res.sendStatus(403);

        // Check if user is admin in DB
        db.get(`SELECT role FROM users WHERE id = ?`, [user.id], (err, row) => {
            if (err || !row || row.role !== 'admin') {
                return res.sendStatus(403);
            }
            req.user = user;
            next();
        });
    });
};

// Multer setup for KYC uploads
const storage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, 'uploads/');
    },
    filename: (req, file, cb) => {
        cb(null, Date.now() + '-' + file.originalname);
    }
});
const upload = multer({ storage: storage });

// --- AUTH ROUTES ---

// Register
app.post('/api/auth/register', (req, res) => {
    const { name, email, password } = req.body;
    const hashedPassword = bcrypt.hashSync(password, 8);
    const accountNumber = 'ACC' + Math.floor(1000000000 + Math.random() * 9000000000);

    const sql = `INSERT INTO users (name, email, password, account_number, balance) VALUES (?, ?, ?, ?, ?)`;
    db.run(sql, [name, email, hashedPassword, accountNumber, 1000], function (err) { // Initial bonus balance
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'User registered successfully', userId: this.lastID });
    });
});

// Login
app.post('/api/auth/login', (req, res) => {
    const { email, password } = req.body;
    const sql = `SELECT * FROM users WHERE email = ?`;
    db.get(sql, [email], (err, user) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!user) return res.status(404).json({ error: 'User not found' });

        const passwordIsValid = bcrypt.compareSync(password, user.password);
        if (!passwordIsValid) return res.status(401).json({ token: null, error: 'Invalid password' });

        const token = jwt.sign({ id: user.id }, SECRET_KEY, { expiresIn: 86400 }); // 24 hours
        res.json({ auth: true, token: token, user: { id: user.id, name: user.name, email: user.email, accountNumber: user.account_number, kyc_status: user.kyc_status, role: user.role } });
    });
});

// --- USER ROUTES ---

// Get User Profile & Balance
app.get('/api/user/profile', authenticateToken, (req, res) => {
    const sql = `SELECT id, name, email, balance, account_number, kyc_status FROM users WHERE id = ?`;
    db.get(sql, [req.user.id], (err, user) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(user);
    });
});

// Upload KYC
app.post('/api/user/kyc', authenticateToken, upload.single('document'), (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });

    const sql = `INSERT INTO kyc_documents (user_id, filename, path) VALUES (?, ?, ?)`;
    db.run(sql, [req.user.id, req.file.filename, req.file.path], function (err) {
        if (err) return res.status(500).json({ error: err.message });

        // Update user KYC status
        db.run(`UPDATE users SET kyc_status = 'approved' WHERE id = ?`, [req.user.id], (err) => { // Auto-approve for demo
            if (err) console.error(err);
        });

        res.json({ message: 'KYC document uploaded successfully' });
    });
});

// --- TRANSACTION ROUTES ---

// Transfer Funds
app.post('/api/transactions/transfer', authenticateToken, (req, res) => {
    const { recipientAccount, amount, description } = req.body;
    const senderId = req.user.id;

    if (amount <= 0) return res.status(400).json({ error: 'Invalid amount' });

    db.serialize(() => {
        db.get(`SELECT * FROM users WHERE id = ?`, [senderId], (err, sender) => {
            if (err) return res.status(500).json({ error: err.message });
            if (sender.balance < amount) return res.status(400).json({ error: 'Insufficient funds' });

            db.get(`SELECT * FROM users WHERE account_number = ?`, [recipientAccount], (err, recipient) => {
                if (err) return res.status(500).json({ error: err.message });
                if (!recipient) return res.status(404).json({ error: 'Recipient not found' });
                if (recipient.id === senderId) return res.status(400).json({ error: 'Cannot transfer to self' });

                // Deduct from sender
                db.run(`UPDATE users SET balance = balance - ? WHERE id = ?`, [amount, senderId]);
                // Add to recipient
                db.run(`UPDATE users SET balance = balance + ? WHERE id = ?`, [amount, recipient.id]);

                // Record transactions
                const stmt = db.prepare(`INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)`);
                stmt.run(senderId, 'debit', amount, `Transfer to ${recipient.name} (${description})`);
                stmt.run(recipient.id, 'credit', amount, `Transfer from ${sender.name} (${description})`);
                stmt.finalize();

                res.json({ message: 'Transfer successful' });
            });
        });
    });
});

// Get Transactions (Statement)
app.get('/api/transactions/history', authenticateToken, (req, res) => {
    const sql = `SELECT * FROM transactions WHERE user_id = ? ORDER BY date DESC`;
    db.all(sql, [req.user.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// --- LOAN ROUTES ---

// Apply Loan
app.post('/api/loans/apply', authenticateToken, (req, res) => {
    const { amount, reason } = req.body;
    const sql = `INSERT INTO loans (user_id, amount, reason, status) VALUES (?, ?, ?, 'pending')`;
    db.run(sql, [req.user.id, amount, reason], function (err) {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Loan application submitted successfully' });
    });
});

// Get Loans
app.get('/api/loans/my-loans', authenticateToken, (req, res) => {
    const sql = `SELECT * FROM loans WHERE user_id = ? ORDER BY date DESC`;
    db.all(sql, [req.user.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// --- NEW FEATURES ROUTES ---

// 1. Beneficiaries
app.get('/api/beneficiaries', authenticateToken, (req, res) => {
    db.all(`SELECT * FROM beneficiaries WHERE user_id = ?`, [req.user.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/beneficiaries', authenticateToken, (req, res) => {
    const { name, account_number, bank_name, ifsc } = req.body;
    db.run(`INSERT INTO beneficiaries (user_id, name, account_number, bank_name, ifsc) VALUES (?, ?, ?, ?, ?)`,
        [req.user.id, name, account_number, bank_name, ifsc], function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ id: this.lastID, message: 'Beneficiary added' });
        });
});

// 2. Bills
app.get('/api/bills', authenticateToken, (req, res) => {
    db.all(`SELECT * FROM bills WHERE user_id = ? ORDER BY due_date ASC`, [req.user.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.post('/api/bills/pay/:id', authenticateToken, (req, res) => {
    const billId = req.params.id;
    const userId = req.user.id;

    db.get(`SELECT * FROM bills WHERE id = ? AND user_id = ?`, [billId, userId], (err, bill) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!bill) return res.status(404).json({ error: 'Bill not found' });
        if (bill.status === 'paid') return res.status(400).json({ error: 'Bill already paid' });

        db.get(`SELECT balance FROM users WHERE id = ?`, [userId], (err, user) => {
            if (user.balance < bill.amount) return res.status(400).json({ error: 'Insufficient funds' });

            db.serialize(() => {
                db.run(`UPDATE users SET balance = balance - ? WHERE id = ?`, [bill.amount, userId]);
                db.run(`UPDATE bills SET status = 'paid' WHERE id = ?`, [billId]);
                db.run(`INSERT INTO transactions (user_id, type, amount, description, category) VALUES (?, 'debit', ?, ?, ?)`,
                    [userId, bill.amount, `Bill Payment: ${bill.biller_name}`, bill.category]);
                res.json({ message: 'Bill paid successfully' });
            });
        });
    });
});

// 3. Notifications
app.get('/api/notifications', authenticateToken, (req, res) => {
    db.all(`SELECT * FROM notifications WHERE user_id = ? ORDER BY date DESC`, [req.user.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

app.put('/api/notifications/read/:id', authenticateToken, (req, res) => {
    db.run(`UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?`, [req.params.id, req.user.id], (err) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json({ message: 'Marked as read' });
    });
});

// 4. Analytics (Spending by Category)
app.get('/api/analytics/spending', authenticateToken, (req, res) => {
    const sql = `SELECT category, SUM(amount) as total FROM transactions WHERE user_id = ? AND type = 'debit' GROUP BY category`;
    db.all(sql, [req.user.id], (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// 5. Scheduled Transfers (Mock Execution Logic would go here in a real app)
app.post('/api/transfers/schedule', authenticateToken, (req, res) => {
    const { recipient_account, amount, frequency, next_execution_date } = req.body;
    db.run(`INSERT INTO scheduled_transfers (user_id, recipient_account, amount, frequency, next_execution_date) VALUES (?, ?, ?, ?, ?)`,
        [req.user.id, recipient_account, amount, frequency, next_execution_date], function (err) {
            if (err) return res.status(500).json({ error: err.message });
            res.json({ message: 'Transfer scheduled successfully' });
        });
});

// 6. OTP (Mock)
app.post('/api/auth/otp/generate', authenticateToken, (req, res) => {
    // In a real app, send SMS. Here, just return it.
    const otp = Math.floor(100000 + Math.random() * 900000);
    console.log(`GENERATED OTP FOR USER ${req.user.id}: ${otp}`);
    res.json({ message: 'OTP sent', otp: otp }); // Returning OTP for demo purposes
});

app.post('/api/auth/otp/verify', authenticateToken, (req, res) => {
    const { otp } = req.body;
    // Mock verification
    if (otp) {
        res.json({ message: 'OTP verified' });
    } else {
        res.status(400).json({ error: 'Invalid OTP' });
    }
});

// 7. International Transfer (Mock)
app.post('/api/transactions/international', authenticateToken, (req, res) => {
    const { recipientAccount, amount, currency, swiftCode } = req.body;
    // Mock currency conversion (e.g., 1 USD = 80 INR)
    const exchangeRate = 80;
    const inrAmount = amount * exchangeRate;

    db.get(`SELECT balance FROM users WHERE id = ?`, [req.user.id], (err, user) => {
        if (user.balance < inrAmount) return res.status(400).json({ error: 'Insufficient funds' });

        db.serialize(() => {
            db.run(`UPDATE users SET balance = balance - ? WHERE id = ?`, [inrAmount, req.user.id]);
            db.run(`INSERT INTO transactions (user_id, type, amount, description, category) VALUES (?, 'debit', ?, ?, 'International')`,
                [req.user.id, inrAmount, `Intl Transfer to ${recipientAccount} (${currency})`, 'Transfer']);
            res.json({ message: 'International transfer successful' });
        });
    });
});


// --- ADMIN ROUTES ---

// Admin Stats
app.get('/api/admin/stats', authenticateAdmin, (req, res) => {
    const stats = {};
    db.serialize(() => {
        db.get(`SELECT COUNT(*) as count FROM users`, (err, row) => stats.totalUsers = row.count);
        db.get(`SELECT SUM(balance) as total FROM users`, (err, row) => stats.totalDeposits = row.total);
        db.get(`SELECT COUNT(*) as count FROM transactions`, (err, row) => stats.totalTransactions = row.count);
        db.get(`SELECT COUNT(*) as count FROM loans WHERE status = 'approved'`, (err, row) => {
            stats.activeLoans = row.count;
            res.json(stats);
        });
    });
});

// Admin Users List
app.get('/api/admin/users', authenticateAdmin, (req, res) => {
    db.all(`SELECT id, name, email, account_number, balance, role, kyc_status FROM users`, (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Admin Transactions List
app.get('/api/admin/transactions', authenticateAdmin, (req, res) => {
    db.all(`SELECT t.*, u.name as user_name FROM transactions t JOIN users u ON t.user_id = u.id ORDER BY t.date DESC LIMIT 100`, (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Admin Loans List
app.get('/api/admin/loans', authenticateAdmin, (req, res) => {
    const sql = `
        SELECT l.*, u.name as user_name, u.credit_score, u.balance as user_balance 
        FROM loans l 
        JOIN users u ON l.user_id = u.id 
        ORDER BY l.date DESC
    `;
    db.all(sql, (err, rows) => {
        if (err) return res.status(500).json({ error: err.message });
        res.json(rows);
    });
});

// Admin Approve Loan
app.post('/api/admin/loans/approve/:id', authenticateAdmin, (req, res) => {
    const loanId = req.params.id;

    db.get(`SELECT l.*, u.credit_score, u.balance, u.id as user_id FROM loans l JOIN users u ON l.user_id = u.id WHERE l.id = ?`, [loanId], (err, loan) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!loan) return res.status(404).json({ error: 'Loan not found' });
        if (loan.status !== 'pending') return res.status(400).json({ error: 'Loan is not pending' });

        // Check Credit Score (Threshold 450)
        const creditScore = loan.credit_score || 700; // Default to 700 if not set
        if (creditScore < 450) {
            return res.status(400).json({ error: `Credit score too low (${creditScore}). Minimum 450 required.` });
        }

        // Check Balance (Must be positive to show stability, or just > 0)
        if (loan.balance < 0) {
            return res.status(400).json({ error: 'User has negative balance. Cannot approve loan.' });
        }

        db.serialize(() => {
            // Update Loan Status
            db.run(`UPDATE loans SET status = 'approved' WHERE id = ?`, [loanId]);

            // Credit User Balance
            db.run(`UPDATE users SET balance = balance + ? WHERE id = ?`, [loan.amount, loan.user_id]);

            // Record Transaction
            db.run(`INSERT INTO transactions (user_id, type, amount, description, category) VALUES (?, 'credit', ?, ?, 'Loan')`,
                [loan.user_id, loan.amount, `Loan Disbursed (ID: ${loanId})`]);

            res.json({ message: 'Loan approved and disbursed successfully' });
        });
    });
});

// Admin Collect Loan
app.post('/api/admin/loans/collect/:id', authenticateAdmin, (req, res) => {
    const loanId = req.params.id;
    const INTEREST_RATE = 0.05; // 5% Interest

    db.get(`SELECT l.*, u.balance, u.id as user_id FROM loans l JOIN users u ON l.user_id = u.id WHERE l.id = ?`, [loanId], (err, loan) => {
        if (err) return res.status(500).json({ error: err.message });
        if (!loan) return res.status(404).json({ error: 'Loan not found' });
        if (loan.status !== 'approved') return res.status(400).json({ error: 'Loan is not active' });

        const totalAmount = loan.amount * (1 + INTEREST_RATE);

        if (loan.balance < totalAmount) {
            return res.status(400).json({ error: `Insufficient user balance. Required: $${totalAmount.toFixed(2)}` });
        }

        db.serialize(() => {
            // Update Loan Status
            db.run(`UPDATE loans SET status = 'paid' WHERE id = ?`, [loanId]);

            // Deduct from User Balance
            db.run(`UPDATE users SET balance = balance - ? WHERE id = ?`, [totalAmount, loan.user_id]);

            // Record Transaction
            db.run(`INSERT INTO transactions (user_id, type, amount, description, category) VALUES (?, 'debit', ?, ?, 'Loan Repayment')`,
                [loan.user_id, totalAmount, `Loan Repayment (ID: ${loanId}) + 5% Interest`]);

            res.json({ message: `Loan collected successfully. Amount: $${totalAmount.toFixed(2)}` });
        });
    });
});

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
