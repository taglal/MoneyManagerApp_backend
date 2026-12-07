const express = require("express");
const router = express.Router();

const database = require("../config/database");
const auth = require("../middleware/auth");

// KATEGÓRIÁK LEKÉRÉSE
router.get("/", auth, (req, res) => {

    const sql = `
        SELECT *
        FROM categories
        WHERE user_id = ? OR user_id IS NULL
        ORDER BY category_type, name
    `;

    database.query(sql, [req.user.id], (err, result) => {

        if (err) {
            return res.status(500).json({
                message: "Categories loading failed!",
                error: err.message
            });
        }

        res.status(200).json({
            message: "Categories loaded successfully!",
            categories: result
        });

    });

});

module.exports = router;