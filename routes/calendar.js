
const express = require("express");
const router = express.Router();

const database = require("../config/database");
const auth = require("../middleware/auth");

// CALENDAR EVENTS
router.get("/", auth, (req, res) => {
    const { start, end, wallet_id } = req.query;

    // DÁTUMOK ELLENŐRZÉSE
    if (!start || !end) {
        return res.status(400).json({
            message: "Start date and end date are required!"
        });
    }

    const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

    if (!dateRegex.test(start) || !dateRegex.test(end)) {
        return res.status(400).json({
            message: "Invalid date format! Use YYYY-MM-DD."
        });
    }

    const startDate = new Date(start + "T00:00:00Z");
    const endDate = new Date(end + "T00:00:00Z");

    if (
        Number.isNaN(startDate.getTime()) ||
        Number.isNaN(endDate.getTime()) ||
        startDate.toISOString().slice(0, 10) !== start ||
        endDate.toISOString().slice(0, 10) !== end ||
        start > end
    ) {
        return res.status(400).json({
            message: "Invalid date range!"
        });
    }

    // ALAP SQL
    let transactionSql = `
        SELECT
            t.id,
            t.wallet_id,
            w.name AS wallet_name,
            t.category_id,
            c.name AS category_name,
            t.type,
            t.amount,
            t.note,
            t.transaction_date AS event_date,
            t.recurring_id,
            'transaction' AS event_type
        FROM transactions t
        INNER JOIN wallets w ON t.wallet_id = w.id
        LEFT JOIN categories c ON t.category_id = c.id
        WHERE t.user_id = ?
        AND t.transaction_date BETWEEN ? AND ?
    `;

    const transactionParams = [
        req.user.id,
        start,
        end
    ];

    if (wallet_id) {
        transactionSql += " AND t.wallet_id = ?";
        transactionParams.push(wallet_id);
    }

    transactionSql += " ORDER BY t.transaction_date ASC";

    // ÁTVEZETÉSEK
    let transferSql = `
        SELECT
            tr.id,
            tr.source_wallet_id,
            sw.name AS source_wallet_name,
            tr.target_wallet_id,
            tw.name AS target_wallet_name,
            tr.sent_amount,
            tr.received_amount,
            tr.transfer_date AS event_date,
            tr.note,
            'transfer' AS event_type
        FROM transfers tr
        INNER JOIN wallets sw ON tr.source_wallet_id = sw.id
        INNER JOIN wallets tw ON tr.target_wallet_id = tw.id
        WHERE tr.user_id = ?
        AND tr.transfer_date BETWEEN ? AND ?
    `;

    const transferParams = [
        req.user.id,
        start,
        end
    ];

    if (wallet_id) {
        transferSql += `
            AND (
                tr.source_wallet_id = ?
                OR tr.target_wallet_id = ?
            )
        `;

        transferParams.push(wallet_id, wallet_id);
    }

    transferSql += " ORDER BY tr.transfer_date ASC";

    // LEKÉRDEZÉSEK
    database.query(
        transactionSql,
        transactionParams,
        (transactionError, transactions) => {
            if (transactionError) {
                console.error(transactionError);

                return res.status(500).json({
                    message: "Could not load calendar transactions!"
                });
            }

            database.query(
                transferSql,
                transferParams,
                (transferError, transfers) => {
                    if (transferError) {
                        console.error(transferError);

                        return res.status(500).json({
                            message: "Could not load calendar transfers!"
                        });
                    }

                    // ESEMÉNYEK ÖSSZEFŰZÉSE
                    const events = [
                        ...transactions,
                        ...transfers
                    ];

                    events.sort((a, b) => {
                        return new Date(a.event_date) -
                            new Date(b.event_date);
                    });

                    return res.status(200).json({
                        message: "Calendar events loaded successfully!",
                        period: {
                            start,
                            end
                        },
                        total: events.length,
                        events
                    });
                }
            );
        }
    );
});

module.exports = router;
