
const express = require("express");
const router = express.Router();

const database = require("../config/database");
const auth = require("../middleware/auth");

// SEGÉDFÜGGVÉNY: PÉNZTÁRCA ÉS KATEGÓRIA ELLENŐRZÉSE
const validateResources = (userId, walletId, categoryId, type, callback) => {

    database.query(
        "SELECT id FROM wallets WHERE id = ? AND user_id = ?",
        [walletId, userId],
        (err, wallets) => {

            if (err) return callback(err);
            if (wallets.length === 0) {
                return callback(null, false, "Wallet not found!");
            }

            if (!categoryId) {
                return callback(null, true);
            }

            const sql = `
                SELECT id
                FROM categories
                WHERE id = ?
                AND (user_id = ? OR user_id IS NULL)
                AND category_type = ?
            `;

            database.query(sql, [categoryId, userId, type], (err, categories) => {

                if (err) return callback(err);

                if (categories.length === 0) {
                    return callback(
                        null,
                        false,
                        "Category not found or category type does not match!"
                    );
                }

                callback(null, true);
            });
        }
    );
};


// TRANZAKCIÓK LEKÉRÉSE SZŰRÉSSEL ÉS LAPOZÁSSAL
router.get("/", auth, (req, res) => {

    const {
        wallet_id,
        category_id,
        type,
        start_date,
        end_date,
        page = 1,
        limit = 10,
        sort = "transaction_date",
        order = "DESC"
    } = req.query;

    const allowedSort = [
        "transaction_date",
        "amount",
        "created_at"
    ];

    if (!allowedSort.includes(sort)) {
        return res.status(400).json({
            message: "Invalid sorting field!"
        });
    }

    if (type && !["income", "expense"].includes(type)) {
        return res.status(400).json({
            message: "Invalid transaction type!"
        });
    }

    const currentPage = Number(page);
    const pageLimit = Number(limit);

    if (
        !Number.isInteger(currentPage) ||
        currentPage < 1 ||
        !Number.isInteger(pageLimit) ||
        pageLimit < 1 ||
        pageLimit > 100
    ) {
        return res.status(400).json({
            message: "Invalid pagination values!"
        });
    }

    const sortOrder = order.toUpperCase();

    if (!["ASC", "DESC"].includes(sortOrder)) {
        return res.status(400).json({
            message: "Invalid sorting order!"
        });
    }

    let sql = `
        SELECT t.*
        FROM transactions t
        INNER JOIN wallets w ON t.wallet_id = w.id
        WHERE t.user_id = ?
        AND w.user_id = ?
    `;

    const params = [req.user.id, req.user.id];

    if (wallet_id) {
        sql += " AND t.wallet_id = ?";
        params.push(wallet_id);
    }

    if (category_id) {
        sql += " AND t.category_id = ?";
        params.push(category_id);
    }

    if (type) {
        sql += " AND t.type = ?";
        params.push(type);
    }

    if (start_date) {
        sql += " AND t.transaction_date >= ?";
        params.push(start_date);
    }

    if (end_date) {
        sql += " AND t.transaction_date <= ?";
        params.push(end_date);
    }

    const countSql = `
        SELECT COUNT(*) AS total
        FROM transactions t
        INNER JOIN wallets w ON t.wallet_id = w.id
        WHERE ${sql.split("WHERE")[1]}
    `;

    database.query(countSql, params, (err, countResult) => {

        if (err) {
            return res.status(500).json({
                message: "Transaction count failed!",
                error: err.message
            });
        }

        const total = countResult[0].total;

        sql += ` ORDER BY t.${sort} ${sortOrder} LIMIT ? OFFSET ?`;

        const offset = (currentPage - 1) * pageLimit;

        database.query(
            sql,
            [...params, pageLimit, offset],
            (err, result) => {

                if (err) {
                    return res.status(500).json({
                        message: "Transactions loading failed!",
                        error: err.message
                    });
                }

                res.status(200).json({
                    message: "Transactions loaded successfully!",
                    pagination: {
                        total,
                        page: currentPage,
                        limit: pageLimit,
                        totalPages: Math.ceil(total / pageLimit)
                    },
                    transactions: result
                });
            }
        );
    });
});


// TRANZAKCIÓ RÉSZLETEI
router.get("/:id", auth, (req, res) => {

    const sql = `
        SELECT *
        FROM transactions
        WHERE id = ? AND user_id = ?
    `;

    database.query(sql, [req.params.id, req.user.id], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Transaction loading failed!",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(404).json({
                message: "Transaction not found!"
            });
        }

        res.status(200).json({
            message: "Transaction loaded successfully!",
            transaction: result[0]
        });
    });
});


// TRANZAKCIÓ LÉTREHOZÁSA
router.post("/", auth, (req, res) => {

    const {
        wallet_id,
        category_id,
        type,
        amount,
        note,
        transaction_date
    } = req.body;

    if (
        !wallet_id ||
        !type ||
        amount === undefined ||
        !transaction_date
    ) {
        return res.status(400).json({
            message: "Wallet, type, amount and transaction date are required!"
        });
    }

    if (!["income", "expense"].includes(type)) {
        return res.status(400).json({
            message: "Type must be income or expense!"
        });
    }

    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return res.status(400).json({
            message: "Amount must be greater than zero!"
        });
    }

    if (isNaN(Date.parse(transaction_date))) {
        return res.status(400).json({
            message: "Invalid transaction date!"
        });
    }

    validateResources(
        req.user.id,
        wallet_id,
        category_id,
        type,
        (err, valid, message) => {

            if (err) {
                return res.status(500).json({
                    message: "Resource validation failed!",
                    error: err.message
                });
            }

            if (!valid) {
                return res.status(400).json({
                    message
                });
            }

            const sql = `
                INSERT INTO transactions
                (user_id, wallet_id, category_id, amount, type, note, transaction_date)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `;

            database.query(
                sql,
                [
                    req.user.id,
                    wallet_id,
                    category_id || null,
                    numericAmount,
                    type,
                    note || null,
                    transaction_date
                ],
                (err, result) => {

                    if (err) {
                        return res.status(500).json({
                            message: "Transaction creation failed!",
                            error: err.message
                        });
                    }

                    res.status(201).json({
                        message: "Transaction created successfully!",
                        transactionId: result.insertId
                    });
                }
            );
        }
    );
});


// TRANZAKCIÓ MÓDOSÍTÁSA
router.put("/:id", auth, (req, res) => {

    const {
        wallet_id,
        category_id,
        type,
        amount,
        note,
        transaction_date
    } = req.body;

    if (
        !wallet_id ||
        !type ||
        amount === undefined ||
        !transaction_date
    ) {
        return res.status(400).json({
            message: "Please provide all required transaction fields!"
        });
    }

    if (!["income", "expense"].includes(type)) {
        return res.status(400).json({
            message: "Invalid transaction type!"
        });
    }

    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        return res.status(400).json({
            message: "Amount must be greater than zero!"
        });
    }

    if (isNaN(Date.parse(transaction_date))) {
        return res.status(400).json({
            message: "Invalid transaction date!"
        });
    }

    const checkSql = `
        SELECT id
        FROM transactions
        WHERE id = ? AND user_id = ?
    `;

    database.query(
        checkSql,
        [req.params.id, req.user.id],
        (err, existing) => {

            if (err) {
                return res.status(500).json({
                    message: "Transaction check failed!",
                    error: err.message
                });
            }

            if (existing.length === 0) {
                return res.status(404).json({
                    message: "Transaction not found!"
                });
            }

            validateResources(
                req.user.id,
                wallet_id,
                category_id,
                type,
                (err, valid, message) => {

                    if (err) {
                        return res.status(500).json({
                            message: "Resource validation failed!",
                            error: err.message
                        });
                    }

                    if (!valid) {
                        return res.status(400).json({
                            message
                        });
                    }

                    const sql = `
                        UPDATE transactions
                        SET wallet_id = ?,
                            category_id = ?,
                            type = ?,
                            amount = ?,
                            note = ?,
                            transaction_date = ?
                        WHERE id = ? AND user_id = ?
                    `;

                    database.query(
                        sql,
                        [
                            wallet_id,
                            category_id || null,
                            type,
                            numericAmount,
                            note || null,
                            transaction_date,
                            req.params.id,
                            req.user.id
                        ],
                        (err) => {

                            if (err) {
                                return res.status(500).json({
                                    message: "Transaction update failed!",
                                    error: err.message
                                });
                            }

                            res.status(200).json({
                                message: "Transaction updated successfully!"
                            });
                        }
                    );
                }
            );
        }
    );
});


// TRANZAKCIÓ TÖRLÉSE
router.delete("/:id", auth, (req, res) => {

    const sql = `
        DELETE FROM transactions
        WHERE id = ? AND user_id = ?
    `;

    database.query(
        sql,
        [req.params.id, req.user.id],
        (err, result) => {

            if (err) {
                return res.status(500).json({
                    message: "Transaction deletion failed!",
                    error: err.message
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    message: "Transaction not found!"
                });
            }

            res.status(200).json({
                message: "Transaction deleted successfully!"
            });
        }
    );
});

module.exports = router;
