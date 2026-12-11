
const express = require("express");
const router = express.Router();

const database = require("../config/database");
const auth = require("../middleware/auth");

// Adatbázis-lekérdezés Promise segítségével
function query(sql, params = []) {
    return new Promise((resolve, reject) => {
        database.query(sql, params, (err, results) => {
            if (err) {
                reject(err);
            } else {
                resolve(results);
            }
        });
    });
}

// Szűrési feltételek
function getFilters(req, alias = "t") {
    const conditions = [`${alias}.user_id = ?`];
    const params = [req.user.id];

    if (req.query.start_date) {
        conditions.push(`${alias}.transaction_date >= ?`);
        params.push(req.query.start_date);
    }

    if (req.query.end_date) {
        conditions.push(`${alias}.transaction_date <= ?`);
        params.push(req.query.end_date);
    }

    if (req.query.wallet_id) {
        conditions.push(`${alias}.wallet_id = ?`);
        params.push(req.query.wallet_id);
    }

    return {
        where: conditions.join(" AND "),
        params
    };
}

// Pénztárcák egyenlegének lekérdezése
async function getWalletBalances(userId, walletId = null) {
    let sql = `
        SELECT
            w.id,
            w.name,
            w.currency,
            w.opening_balance,

            w.opening_balance
            + COALESCE((
                SELECT SUM(
                    CASE
                        WHEN t.type = 'income' THEN t.amount
                        WHEN t.type = 'expense' THEN -t.amount
                        ELSE 0
                    END
                )
                FROM transactions t
                WHERE t.wallet_id = w.id
                AND t.user_id = w.user_id
            ), 0)

            + COALESCE((
                SELECT SUM(tr.received_amount)
                FROM transfers tr
                WHERE tr.target_wallet_id = w.id
                AND tr.user_id = w.user_id
            ), 0)

            - COALESCE((
                SELECT SUM(tr.sent_amount)
                FROM transfers tr
                WHERE tr.source_wallet_id = w.id
                AND tr.user_id = w.user_id
            ), 0) AS balance

        FROM wallets w
        WHERE w.user_id = ?
    `;

    const params = [userId];

    if (walletId) {
        sql += " AND w.id = ?";
        params.push(walletId);
    }

    sql += " ORDER BY w.id";

    return await query(sql, params);
}

// Dátumfeltétel hozzáadása
function addDateFilters(req, column, conditions, params) {
    if (req.query.start_date) {
        conditions.push(`${column} >= ?`);
        params.push(req.query.start_date);
    }

    if (req.query.end_date) {
        conditions.push(`${column} <= ?`);
        params.push(req.query.end_date);
    }
}

// 1. ÖSSZESÍTETT STATISZTIKA
router.get("/summary", auth, async (req, res) => {
    try {
        const filters = getFilters(req);

        const sql = `
            SELECT
                COALESCE(SUM(
                    CASE
                        WHEN t.type = 'income' THEN t.amount
                        ELSE 0
                    END
                ), 0) AS total_income,

                COALESCE(SUM(
                    CASE
                        WHEN t.type = 'expense' THEN t.amount
                        ELSE 0
                    END
                ), 0) AS total_expenses,

                COALESCE(SUM(
                    CASE
                        WHEN t.type = 'income' THEN t.amount
                        WHEN t.type = 'expense' THEN -t.amount
                        ELSE 0
                    END
                ), 0) AS net

            FROM transactions t
            WHERE ${filters.where}
        `;

        const results = await query(sql, filters.params);

        const wallets = await getWalletBalances(
            req.user.id,
            req.query.wallet_id || null
        );

        const currentBalance = wallets.reduce(
            (sum, wallet) => sum + Number(wallet.balance),
            0
        );

        res.status(200).json({
            message: "Summary statistics loaded successfully!",
            summary: {
                total_income: Number(results[0].total_income),
                total_expenses: Number(results[0].total_expenses),
                net: Number(results[0].net),
                current_balance: currentBalance
            }
        });

    } catch (err) {
        res.status(500).json({
            message: "Error loading summary statistics!",
            error: err.message
        });
    }
});

// 2. HAVI STATISZTIKA
router.get("/monthly", auth, async (req, res) => {
    try {
        const filters = getFilters(req);

        const sql = `
            SELECT
                YEAR(t.transaction_date) AS year,
                MONTH(t.transaction_date) AS month,

                COALESCE(SUM(
                    CASE
                        WHEN t.type = 'income' THEN t.amount
                        ELSE 0
                    END
                ), 0) AS total_income,

                COALESCE(SUM(
                    CASE
                        WHEN t.type = 'expense' THEN t.amount
                        ELSE 0
                    END
                ), 0) AS total_expenses

            FROM transactions t
            WHERE ${filters.where}

            GROUP BY
                YEAR(t.transaction_date),
                MONTH(t.transaction_date)

            ORDER BY year ASC, month ASC
        `;

        const results = await query(sql, filters.params);

        res.status(200).json({
            message: "Monthly statistics loaded successfully!",
            monthly: results
        });

    } catch (err) {
        res.status(500).json({
            message: "Error loading monthly statistics!",
            error: err.message
        });
    }
});

// 3. KATEGÓRIÁNKÉNTI STATISZTIKA
router.get("/categories", auth, async (req, res) => {
    try {
        const filters = getFilters(req);

        const sql = `
            SELECT
                c.id AS category_id,
                c.name AS category_name,
                c.category_type,
                c.color,
                c.icon,

                COALESCE(SUM(t.amount), 0) AS total_amount,
                COUNT(t.id) AS transaction_count

            FROM transactions t

            LEFT JOIN categories c
                ON t.category_id = c.id

            WHERE ${filters.where}

            GROUP BY
                c.id,
                c.name,
                c.category_type,
                c.color,
                c.icon

            ORDER BY total_amount DESC
        `;

        const results = await query(sql, filters.params);

        res.status(200).json({
            message: "Category statistics loaded successfully!",
            categories: results
        });

    } catch (err) {
        res.status(500).json({
            message: "Error loading category statistics!",
            error: err.message
        });
    }
});

// 4. EGYENLEGTÖRTÉNET
router.get("/balance-history", auth, async (req, res) => {
    try {
        const walletId = req.query.wallet_id || null;

        const wallets = await getWalletBalances(
            req.user.id,
            walletId
        );

        if (walletId && wallets.length === 0) {
            return res.status(404).json({
                message: "Wallet not found!"
            });
        }

        // Kezdő egyenleg
        let initialBalance = wallets.reduce(
            (sum, wallet) => sum + Number(wallet.opening_balance),
            0
        );

        // Kezdődátum előtti tranzakciók
        if (req.query.start_date) {
            const conditions = [
                "user_id = ?",
                "transaction_date < ?"
            ];

            const params = [
                req.user.id,
                req.query.start_date
            ];

            if (walletId) {
                conditions.push("wallet_id = ?");
                params.push(walletId);
            }

            const sql = `
                SELECT
                    COALESCE(SUM(
                        CASE
                            WHEN type = 'income' THEN amount
                            WHEN type = 'expense' THEN -amount
                            ELSE 0
                        END
                    ), 0) AS amount
                FROM transactions
                WHERE ${conditions.join(" AND ")}
            `;

            const results = await query(sql, params);

            initialBalance += Number(results[0].amount);

            // Kezdődátum előtti átvezetések
            let transferSql;
            let transferParams;

            if (walletId) {
                transferSql = `
                    SELECT
                        COALESCE(SUM(
                            CASE
                                WHEN target_wallet_id = ?
                                THEN received_amount
                                ELSE -sent_amount
                            END
                        ), 0) AS amount
                    FROM transfers
                    WHERE user_id = ?
                    AND transfer_date < ?
                    AND (
                        source_wallet_id = ?
                        OR target_wallet_id = ?
                    )
                `;

                transferParams = [
                    walletId,
                    req.user.id,
                    req.query.start_date,
                    walletId,
                    walletId
                ];

            } else {
                transferSql = `
                    SELECT
                        COALESCE(SUM(received_amount), 0)
                        - COALESCE(SUM(sent_amount), 0) AS amount
                    FROM transfers
                    WHERE user_id = ?
                    AND transfer_date < ?
                `;

                transferParams = [
                    req.user.id,
                    req.query.start_date
                ];
            }

            const transferResults = await query(
                transferSql,
                transferParams
            );

            initialBalance += Number(transferResults[0].amount);
        }

        // Tranzakciók lekérdezése
        const transactionConditions = ["user_id = ?"];
        const transactionParams = [req.user.id];

        if (walletId) {
            transactionConditions.push("wallet_id = ?");
            transactionParams.push(walletId);
        }

        addDateFilters(
            req,
            "transaction_date",
            transactionConditions,
            transactionParams
        );

        const transactionSql = `
            SELECT
                transaction_date AS movement_date,

                CASE
                    WHEN type = 'income' THEN amount
                    WHEN type = 'expense' THEN -amount
                    ELSE 0
                END AS amount,

                type AS movement_type,
                note

            FROM transactions
            WHERE ${transactionConditions.join(" AND ")}
        `;

        const transactions = await query(
            transactionSql,
            transactionParams
        );

        // Átvezetések lekérdezése
        const transferConditions = ["user_id = ?"];
        const transferParams = [req.user.id];

        let transferAmount;

        if (walletId) {
            transferAmount = `
                CASE
                    WHEN target_wallet_id = ?
                    THEN received_amount
                    ELSE -sent_amount
                END
            `;

            transferParams.push(walletId);

            transferConditions.push(
                "(source_wallet_id = ? OR target_wallet_id = ?)"
            );

            transferParams.push(walletId, walletId);

        } else {
            transferAmount = "received_amount - sent_amount";
        }

        addDateFilters(
            req,
            "transfer_date",
            transferConditions,
            transferParams
        );

        const transferSql = `
            SELECT
                transfer_date AS movement_date,
                ${transferAmount} AS amount,
                'transfer' AS movement_type,
                note

            FROM transfers
            WHERE ${transferConditions.join(" AND ")}
        `;

        const transfers = await query(
            transferSql,
            transferParams
        );

        // Tranzakciók és átvezetések egyesítése
        const movements = [
            ...transactions,
            ...transfers
        ];

        movements.sort((a, b) => {
            return new Date(a.movement_date) - new Date(b.movement_date);
        });

        // Folyamatos egyenleg kiszámítása
        let balance = initialBalance;

        const history = movements.map(movement => {
            balance += Number(movement.amount);

            return {
                date: movement.movement_date,
                type: movement.movement_type,
                note: movement.note,
                change: Number(movement.amount),
                balance: balance
            };
        });

        res.status(200).json({
            message: "Balance history loaded successfully!",
            initial_balance: initialBalance,
            history: history
        });

    } catch (err) {
        res.status(500).json({
            message: "Error loading balance history!",
            error: err.message
        });
    }
});

// 5. PÉNZTÁRCA STATISZTIKÁK
router.get("/wallets", auth, async (req, res) => {
    try {
        const wallets = await getWalletBalances(
            req.user.id,
            req.query.wallet_id || null
        );

        if (req.query.wallet_id && wallets.length === 0) {
            return res.status(404).json({
                message: "Wallet not found!"
            });
        }

        const filters = getFilters(req);

        const sql = `
            SELECT
                t.wallet_id,

                COALESCE(SUM(
                    CASE
                        WHEN t.type = 'income' THEN t.amount
                        ELSE 0
                    END
                ), 0) AS total_income,

                COALESCE(SUM(
                    CASE
                        WHEN t.type = 'expense' THEN t.amount
                        ELSE 0
                    END
                ), 0) AS total_expenses,

                COUNT(t.id) AS transaction_count

            FROM transactions t

            WHERE ${filters.where}

            GROUP BY t.wallet_id
        `;

        const statistics = await query(sql, filters.params);

        const result = wallets.map(wallet => {
            const stat = statistics.find(
                item => Number(item.wallet_id) === Number(wallet.id)
            );

            return {
                id: wallet.id,
                name: wallet.name,
                currency: wallet.currency,
                balance: Number(wallet.balance),
                total_income: stat ? Number(stat.total_income) : 0,
                total_expenses: stat ? Number(stat.total_expenses) : 0,
                transaction_count: stat ? Number(stat.transaction_count) : 0
            };
        });

        res.status(200).json({
            message: "Wallet statistics loaded successfully!",
            wallets: result
        });

    } catch (err) {
        res.status(500).json({
            message: "Error loading wallet statistics!",
            error: err.message
        });
    }
});

// 6. LEGNAGYOBB KIADÁSOK
router.get("/top-expenses", auth, async (req, res) => {
    try {
        const filters = getFilters(req);

        const limit = Math.min(
            Math.max(parseInt(req.query.limit) || 5, 1),
            50
        );

        const sql = `
            SELECT
                t.id,
                t.wallet_id,
                t.category_id,
                c.name AS category_name,
                t.amount,
                t.note,
                t.transaction_date

            FROM transactions t

            LEFT JOIN categories c
                ON t.category_id = c.id

            WHERE ${filters.where}
            AND t.type = 'expense'

            ORDER BY t.amount DESC

            LIMIT ?
        `;

        const results = await query(
            sql,
            [...filters.params, limit]
        );

        res.status(200).json({
            message: "Top expenses loaded successfully!",
            top_expenses: results
        });

    } catch (err) {
        res.status(500).json({
            message: "Error loading top expenses!",
            error: err.message
        });
    }
});

module.exports = router;
