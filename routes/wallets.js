
const express = require("express");
const router = express.Router();

const database = require("../config/database");
const auth = require("../middleware/auth");

// PÉNZTÁRCÁK LEKÉRÉSE
router.get("/", auth, (req, res) => {
    const sql = `
        SELECT *
        FROM wallets
        WHERE user_id = ?
        ORDER BY created_at DESC
    `;

    database.query(sql, [req.user.id], (err, result) => {
        if (err) {
            return res.status(500).json({
                message: "Wallets loading failed!",
                error: err.message
            });
        }

        res.status(200).json({
            message: "Wallets loaded successfully!",
            wallets: result
        });
    });
});


// PÉNZTÁRCA LÉTREHOZÁSA
router.post("/", auth, (req, res) => {
    const {
        name,
        description,
        currency,
        opening_balance
    } = req.body;

    if (!name || !name.trim()) {
        return res.status(400).json({
            message: "Wallet name is required!"
        });
    }

    const balance = opening_balance === undefined
        ? 0
        : Number(opening_balance);

    if (!Number.isFinite(balance)) {
        return res.status(400).json({
            message: "Invalid opening balance!"
        });
    }

    const sql = `
        INSERT INTO wallets
        (user_id, name, description, currency, opening_balance)
        VALUES (?, ?, ?, ?, ?)
    `;

    database.query(
        sql,
        [
            req.user.id,
            name.trim(),
            description || null,
            currency || "HUF",
            balance
        ],
        (err, result) => {
            if (err) {
                return res.status(500).json({
                    message: "Wallet creation failed!",
                    error: err.message
                });
            }

            res.status(201).json({
                message: "Wallet created successfully!",
                walletId: result.insertId
            });
        }
    );
});


// PÉNZTÁRCA RÉSZLETEI
router.get("/:id", auth, (req, res) => {
    const sql = `
        SELECT *
        FROM wallets
        WHERE id = ? AND user_id = ?
    `;

    database.query(
        sql,
        [req.params.id, req.user.id],
        (err, result) => {
            if (err) {
                return res.status(500).json({
                    message: "Wallet loading failed!",
                    error: err.message
                });
            }

            if (result.length === 0) {
                return res.status(404).json({
                    message: "Wallet not found!"
                });
            }

            res.status(200).json({
                message: "Wallet loaded successfully!",
                wallet: result[0]
            });
        }
    );
});


// PÉNZTÁRCA EGYENLEGE
router.get("/:id/balance", auth, (req, res) => {
    const sql = `
        SELECT
            w.id,
            w.name,
            w.currency,
            (
                w.opening_balance

                + COALESCE((
                    SELECT SUM(t.amount)
                    FROM transactions t
                    WHERE t.wallet_id = w.id
                    AND t.type = 'income'
                ), 0)

                - COALESCE((
                    SELECT SUM(t.amount)
                    FROM transactions t
                    WHERE t.wallet_id = w.id
                    AND t.type = 'expense'
                ), 0)

                + COALESCE((
                    SELECT SUM(tr.received_amount)
                    FROM transfers tr
                    WHERE tr.target_wallet_id = w.id
                ), 0)

                - COALESCE((
                    SELECT SUM(tr.sent_amount)
                    FROM transfers tr
                    WHERE tr.source_wallet_id = w.id
                ), 0)
            ) AS balance

        FROM wallets w
        WHERE w.id = ? AND w.user_id = ?
    `;

    database.query(
        sql,
        [req.params.id, req.user.id],
        (err, result) => {
            if (err) {
                return res.status(500).json({
                    message: "Balance loading failed!",
                    error: err.message
                });
            }

            if (result.length === 0) {
                return res.status(404).json({
                    message: "Wallet not found!"
                });
            }

            res.status(200).json({
                message: "Balance loaded successfully!",
                wallet: result[0]
            });
        }
    );
});


// PÉNZTÁRCA MÓDOSÍTÁSA
router.put("/:id", auth, (req, res) => {
    const {
        name,
        description,
        currency,
        opening_balance
    } = req.body;

    if (!name || !name.trim() || !currency) {
        return res.status(400).json({
            message: "Name and currency are required!"
        });
    }

    const balance = Number(opening_balance);

    if (!Number.isFinite(balance)) {
        return res.status(400).json({
            message: "Invalid opening balance!"
        });
    }

    const sql = `
        UPDATE wallets
        SET name = ?,
            description = ?,
            currency = ?,
            opening_balance = ?
        WHERE id = ? AND user_id = ?
    `;

    database.query(
        sql,
        [
            name.trim(),
            description || null,
            currency,
            balance,
            req.params.id,
            req.user.id
        ],
        (err, result) => {
            if (err) {
                return res.status(500).json({
                    message: "Wallet update failed!",
                    error: err.message
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    message: "Wallet not found!"
                });
            }

            res.status(200).json({
                message: "Wallet updated successfully!"
            });
        }
    );
});


// PÉNZTÁRCA TÖRLÉSE
router.delete("/:id", auth, (req, res) => {
    const sql = `
        DELETE FROM wallets
        WHERE id = ? AND user_id = ?
    `;

    database.query(
        sql,
        [req.params.id, req.user.id],
        (err, result) => {
            if (err) {
                return res.status(500).json({
                    message: "Wallet deletion failed!",
                    error: err.message
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    message: "Wallet not found!"
                });
            }

            res.status(200).json({
                message: "Wallet deleted successfully!"
            });
        }
    );
});

module.exports = router;
