
const express = require("express");
const router = express.Router();

const database = require("../config/database");
const auth = require("../middleware/auth");

// KÖVETKEZŐ ESEDÉKESSÉG KISZÁMÍTÁSA
function calculateNextDue(date, frequency) {
    const nextDate = new Date(date + "T12:00:00");

    if (frequency === "daily") {
        nextDate.setDate(nextDate.getDate() + 1);
    }

    if (frequency === "weekly") {
        nextDate.setDate(nextDate.getDate() + 7);
    }

    if (frequency === "monthly") {
        const originalDay = nextDate.getDate();
        nextDate.setDate(1);
        nextDate.setMonth(nextDate.getMonth() + 1);

        const lastDay = new Date(
            nextDate.getFullYear(),
            nextDate.getMonth() + 1,
            0
        ).getDate();

        nextDate.setDate(Math.min(originalDay, lastDay));
    }

    if (frequency === "yearly") {
        const month = nextDate.getMonth();
        const day = nextDate.getDate();

        nextDate.setDate(1);
        nextDate.setFullYear(nextDate.getFullYear() + 1);
        nextDate.setMonth(month);

        const lastDay = new Date(
            nextDate.getFullYear(),
            month + 1,
            0
        ).getDate();

        nextDate.setDate(Math.min(day, lastDay));
    }

    return [
        nextDate.getFullYear(),
        String(nextDate.getMonth() + 1).padStart(2, "0"),
        String(nextDate.getDate()).padStart(2, "0")
    ].join("-");
}


// ISMÉTLŐDŐ TRANZAKCIÓK LEKÉRÉSE
router.get("/", auth, (req, res) => {
    const sql = `
        SELECT *
        FROM recurring_transactions
        WHERE user_id = ?
        ORDER BY id DESC
    `;

    database.query(sql, [req.user.id], (err, result) => {
        if (err) {
            return res.status(500).json({
                message: "Recurring transactions loading failed!",
                error: err.message
            });
        }

        res.status(200).json({
            message: "Recurring transactions loaded successfully!",
            recurringTransactions: result
        });
    });
});


// AUTOMATIKUS ESEDÉKES TRANZAKCIÓGENERÁLÁS
router.post("/generate", auth, (req, res) => {
    const today = new Date().toISOString().slice(0, 10);

    database.query(
        `
SELECT
    id,
    user_id,
    wallet_id,
    category_id,
    type,
    amount,
    note,
    frequency,
    DATE_FORMAT(start_date, '%Y-%m-%d') AS start_date,
    DATE_FORMAT(end_date, '%Y-%m-%d') AS end_date,
    DATE_FORMAT(next_due, '%Y-%m-%d') AS next_due,
    active,
    DATE_FORMAT(last_generated, '%Y-%m-%d') AS last_generated
    FROM recurring_transactions
    WHERE user_id = ?
    AND active = 1
    AND next_due <= ?
    ORDER BY next_due ASC
        `,
        [req.user.id, today],
        (err, recurringList) => {
            if (err) {
                return res.status(500).json({
                    message: "Recurring transactions loading failed!",
                    error: err.message
                });
            }

            let index = 0;
            let generated = 0;
            let skipped = 0;

            const processNext = () => {
                if (index >= recurringList.length) {
                    return res.status(200).json({
                        message: "Recurring transaction generation completed!",
                        generated,
                        skipped
                    });
                }

                const recurring = recurringList[index++];

                if (
                    recurring.end_date &&
                    recurring.next_due > recurring.end_date
                ) {
                    return database.query(
                        `
                            UPDATE recurring_transactions
                            SET active = 0
                            WHERE id = ? AND user_id = ?
                        `,
                        [recurring.id, req.user.id],
                        (updateError) => {
                            if (updateError) {
                                return res.status(500).json({
                                    message: "Recurring transaction update failed!",
                                    error: updateError.message
                                });
                            }

                            skipped++;
                            processNext();
                        }
                    );
                }

                const insertSql = `
                    INSERT IGNORE INTO transactions
                    (
                        user_id,
                        wallet_id,
                        category_id,
                        recurring_id,
                        amount,
                        type,
                        note,
                        transaction_date
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                `;

                database.query(
                    insertSql,
                    [
                        recurring.user_id,
                        recurring.wallet_id,
                        recurring.category_id,
                        recurring.id,
                        recurring.amount,
                        recurring.type,
                        recurring.note,
                        recurring.next_due
                    ],
                    (insertError, result) => {
                        if (insertError) {
                            return res.status(500).json({
                                message: "Transaction generation failed!",
                                error: insertError.message
                            });
                        }

                        if (result.affectedRows === 1) {
                            generated++;
                        } else {
                            skipped++;
                        }

                        const nextDue = calculateNextDue(
                            recurring.next_due,
                            recurring.frequency
                        );

                        const shouldDeactivate =
                            recurring.end_date &&
                            nextDue > recurring.end_date;

                        database.query(
                            `
                                UPDATE recurring_transactions
                                SET
                                    last_generated = ?,
                                    next_due = ?,
                                    active = ?
                                WHERE id = ? AND user_id = ?
                            `,
                            [
                                recurring.next_due,
                                nextDue,
                                shouldDeactivate ? 0 : 1,
                                recurring.id,
                                req.user.id
                            ],
                            (updateError) => {
                                if (updateError) {
                                    return res.status(500).json({
                                        message: "Recurring transaction update failed!",
                                        error: updateError.message
                                    });
                                }

                                processNext();
                            }
                        );
                    }
                );
            };

            processNext();
        }
    );
});


// ISMÉTLŐDŐ TRANZAKCIÓ LÉTREHOZÁSA
router.post("/", auth, (req, res) => {
    const {
        wallet_id,
        category_id,
        type,
        amount,
        note,
        frequency,
        start_date,
        end_date
    } = req.body;

    if (
        !wallet_id ||
        !type ||
        !amount ||
        !frequency ||
        !start_date
    ) {
        return res.status(400).json({
            message: "Please fill in all required fields!"
        });
    }

    if (!["income", "expense"].includes(type)) {
        return res.status(400).json({
            message: "Invalid transaction type!"
        });
    }

    if (Number(amount) <= 0 || !Number.isFinite(Number(amount))) {
        return res.status(400).json({
            message: "Amount must be greater than zero!"
        });
    }

    if (!["daily", "weekly", "monthly", "yearly"].includes(frequency)) {
        return res.status(400).json({
            message: "Invalid frequency!"
        });
    }

    if (Number.isNaN(Date.parse(start_date))) {
        return res.status(400).json({
            message: "Invalid start date!"
        });
    }

    if (end_date && (
        Number.isNaN(Date.parse(end_date)) ||
        new Date(end_date) < new Date(start_date)
    )) {
        return res.status(400).json({
            message: "Invalid end date!"
        });
    }

    database.query(
        "SELECT id FROM wallets WHERE id = ? AND user_id = ?",
        [wallet_id, req.user.id],
        (err, walletResult) => {
            if (err) {
                return res.status(500).json({
                    message: "Wallet validation failed!",
                    error: err.message
                });
            }

            if (walletResult.length === 0) {
                return res.status(404).json({
                    message: "Wallet not found!"
                });
            }

            const validateCategory = (callback) => {
                if (!category_id) {
                    return callback(null);
                }

                database.query(
                    `
                        SELECT id, category_type
                        FROM categories
                        WHERE id = ?
                        AND (user_id = ? OR user_id IS NULL)
                    `,
                    [category_id, req.user.id],
                    (err, result) => {
                        if (err) {
                            return callback(err);
                        }

                        if (
                            result.length === 0 ||
                            result[0].category_type !== type
                        ) {
                            return callback("INVALID_CATEGORY");
                        }

                        callback(null);
                    }
                );
            };

            validateCategory((categoryError) => {
                if (categoryError) {
                    if (categoryError === "INVALID_CATEGORY") {
                        return res.status(400).json({
                            message: "Invalid category or category type!"
                        });
                    }

                    return res.status(500).json({
                        message: "Category validation failed!",
                        error: categoryError.message
                    });
                }

                database.query(
                    `
                        INSERT INTO recurring_transactions
                        (
                            user_id, wallet_id, category_id,
                            type, amount, note, frequency,
                            start_date, end_date, next_due
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    `,
                    [
                        req.user.id,
                        wallet_id,
                        category_id || null,
                        type,
                        amount,
                        note || null,
                        frequency,
                        start_date,
                        end_date || null,
                        start_date
                    ],
                    (err, result) => {
                        if (err) {
                            return res.status(500).json({
                                message: "Recurring transaction creation failed!",
                                error: err.message
                            });
                        }

                        res.status(201).json({
                            message: "Recurring transaction created successfully!",
                            recurringId: result.insertId
                        });
                    }
                );
            });
        }
    );
});


// ISMÉTLŐDŐ TRANZAKCIÓ RÉSZLETEI
router.get("/:id", auth, (req, res) => {
    database.query(
        `
            SELECT *
            FROM recurring_transactions
            WHERE id = ? AND user_id = ?
        `,
        [req.params.id, req.user.id],
        (err, result) => {
            if (err) {
                return res.status(500).json({
                    message: "Recurring transaction loading failed!",
                    error: err.message
                });
            }

            if (result.length === 0) {
                return res.status(404).json({
                    message: "Recurring transaction not found!"
                });
            }

            res.status(200).json({
                message: "Recurring transaction loaded successfully!",
                recurringTransaction: result[0]
            });
        }
    );
});


// ISMÉTLŐDŐ TRANZAKCIÓ MÓDOSÍTÁSA
router.put("/:id", auth, (req, res) => {
    const {
        wallet_id,
        category_id,
        type,
        amount,
        note,
        frequency,
        start_date,
        end_date
    } = req.body;

    if (
        !wallet_id ||
        !type ||
        !amount ||
        !frequency ||
        !start_date
    ) {
        return res.status(400).json({
            message: "Please fill in all required fields!"
        });
    }

    if (!["income", "expense"].includes(type)) {
        return res.status(400).json({
            message: "Invalid transaction type!"
        });
    }

    if (Number(amount) <= 0 || !Number.isFinite(Number(amount))) {
        return res.status(400).json({
            message: "Amount must be greater than zero!"
        });
    }

    if (!["daily", "weekly", "monthly", "yearly"].includes(frequency)) {
        return res.status(400).json({
            message: "Invalid frequency!"
        });
    }

    database.query(
        `
            SELECT id
            FROM recurring_transactions
            WHERE id = ? AND user_id = ?
        `,
        [req.params.id, req.user.id],
        (err, existing) => {
            if (err) {
                return res.status(500).json({
                    message: "Recurring transaction check failed!",
                    error: err.message
                });
            }

            if (existing.length === 0) {
                return res.status(404).json({
                    message: "Recurring transaction not found!"
                });
            }

            database.query(
                "SELECT id FROM wallets WHERE id = ? AND user_id = ?",
                [wallet_id, req.user.id],
                (err, walletResult) => {
                    if (err) {
                        return res.status(500).json({
                            message: "Wallet validation failed!",
                            error: err.message
                        });
                    }

                    if (walletResult.length === 0) {
                        return res.status(404).json({
                            message: "Wallet not found!"
                        });
                    }

                    const updateRecurring = () => {
                        database.query(
                            `
                                UPDATE recurring_transactions
                                SET
                                    wallet_id = ?,
                                    category_id = ?,
                                    type = ?,
                                    amount = ?,
                                    note = ?,
                                    frequency = ?,
                                    start_date = ?,
                                    end_date = ?,
                                    next_due = ?
                                WHERE id = ? AND user_id = ?
                            `,
                            [
                                wallet_id,
                                category_id || null,
                                type,
                                amount,
                                note || null,
                                frequency,
                                start_date,
                                end_date || null,
                                start_date,
                                req.params.id,
                                req.user.id
                            ],
                            (err) => {
                                if (err) {
                                    return res.status(500).json({
                                        message: "Recurring transaction update failed!",
                                        error: err.message
                                    });
                                }

                                res.status(200).json({
                                    message: "Recurring transaction updated successfully!"
                                });
                            }
                        );
                    };

                    if (!category_id) {
                        return updateRecurring();
                    }

                    database.query(
                        `
                            SELECT id
                            FROM categories
                            WHERE id = ?
                            AND (user_id = ? OR user_id IS NULL)
                            AND category_type = ?
                        `,
                        [category_id, req.user.id, type],
                        (err, result) => {
                            if (err) {
                                return res.status(500).json({
                                    message: "Category validation failed!",
                                    error: err.message
                                });
                            }

                            if (result.length === 0) {
                                return res.status(400).json({
                                    message: "Invalid category or category type!"
                                });
                            }

                            updateRecurring();
                        }
                    );
                }
            );
        }
    );
});


// ISMÉTLŐDŐ TRANZAKCIÓ AKTIVÁLÁSA / SZÜNETELTETÉSE
router.patch("/:id/status", auth, (req, res) => {
    const { active } = req.body;

    if (![0, 1, true, false].includes(active)) {
        return res.status(400).json({
            message: "Active must be true or false!"
        });
    }

    database.query(
        `
            UPDATE recurring_transactions
            SET active = ?
            WHERE id = ? AND user_id = ?
        `,
        [active ? 1 : 0, req.params.id, req.user.id],
        (err, result) => {
            if (err) {
                return res.status(500).json({
                    message: "Status update failed!",
                    error: err.message
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    message: "Recurring transaction not found!"
                });
            }

            res.status(200).json({
                message: "Recurring transaction status updated successfully!",
                active: Boolean(active)
            });
        }
    );
});


// ISMÉTLŐDŐ TRANZAKCIÓ TÖRLÉSE
router.delete("/:id", auth, (req, res) => {
    database.query(
        `
            DELETE FROM recurring_transactions
            WHERE id = ? AND user_id = ?
        `,
        [req.params.id, req.user.id],
        (err, result) => {
            if (err) {
                return res.status(500).json({
                    message: "Recurring transaction deletion failed!",
                    error: err.message
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    message: "Recurring transaction not found!"
                });
            }

            res.status(200).json({
                message: "Recurring transaction deleted successfully!"
            });
        }
    );
});

module.exports = router;
