const express = require("express");
const router = express.Router();

const database = require("../config/database");
const auth = require("../middleware/auth");

// BANKSZÁMLÁK LEKÉRÉSE
router.get("/", auth, (req, res) => {

    const sql = `
        SELECT *
        FROM accounts
        WHERE user_id = ?
        ORDER BY created_at DESC
    `;

    database.query(sql, [req.user.id], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Accounts loading failed!",
                error: err.message
            });
        }

        res.status(200).json({
            message: "Accounts loaded successfully!",
            accounts: result
        });

    });

});

// BANKSZÁMLA LÉTREHOZÁSA
router.post("/", auth, (req, res) => {

    const { name, account_type, balance, currency } = req.body;

    if (!name || !account_type) {
        return res.status(400).json({
            message: "Name and account type are required!"
        });
    }

    const sql = `
        INSERT INTO accounts
        (user_id, name, account_type, balance, currency)
        VALUES (?, ?, ?, ?, ?)
    `;

    database.query(
        sql,
        [
            req.user.id,
            name,
            account_type,
            balance || 0,
            currency || "HUF"
        ],
        (err, result) => {

            if (err) {
                return res.status(500).json({
                    message: "Account creation failed!",
                    error: err.message
                });
            }

            res.status(201).json({
                message: "Account created successfully!",
                accountId: result.insertId
            });

        }
    );

});

// BANKSZÁMLA MÓDOSÍTÁSA
router.put("/:id", auth, (req, res) => {

    const { name, account_type, balance, currency } = req.body;
    const accountId = req.params.id;

    if (!name || !account_type || balance === undefined || !currency) {
        return res.status(400).json({
            message: "Please provide all account fields!"
        });
    }

    const sql = `
        UPDATE accounts
        SET name = ?, account_type = ?, balance = ?, currency = ?
        WHERE id = ? AND user_id = ?
    `;

    database.query(
        sql,
        [
            name,
            account_type,
            balance,
            currency,
            accountId,
            req.user.id
        ],
        (err, result) => {

            if (err) {
                return res.status(500).json({
                    message: "Account update failed!",
                    error: err.message
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    message: "Account not found!"
                });
            }

            res.status(200).json({
                message: "Account updated successfully!"
            });

        }
    );

});

// BANKSZÁMLA TÖRLÉSE
router.delete("/:id", auth, (req, res) => {

    const accountId = req.params.id;

    const sql = `
        DELETE FROM accounts
        WHERE id = ? AND user_id = ?
    `;

    database.query(
        sql,
        [accountId, req.user.id],
        (err, result) => {

            if (err) {
                return res.status(500).json({
                    message: "Account deletion failed!",
                    error: err.message
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    message: "Account not found!"
                });
            }

            res.status(200).json({
                message: "Account deleted successfully!"
            });

        }
    );

});

module.exports = router;