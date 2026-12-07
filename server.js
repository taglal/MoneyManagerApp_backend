
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const database = require("./config/database");

const usersRoutes = require("./routes/users");
const walletsRoutes = require("./routes/wallets");
const categoriesRoutes = require("./routes/categories");
const transactionsRoutes = require("./routes/transactions");
const recurringRoutes = require("./routes/recurring");
const app = express();

// MIDDLEWARE
app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// API ROUTES
app.use("/api/users", usersRoutes);
app.use("/api/wallets", walletsRoutes);
app.use("/api/categories", categoriesRoutes);
app.use("/api/transactions", transactionsRoutes);
app.use("/api/recurring", recurringRoutes);
// HOME
app.get("/", (req, res) => {
    res.status(200).send("MoneyManager API is running!");
});

// DATABASE TEST
app.get("/api/test-db", (req, res) => {
    database.query("SELECT 1 AS test", (err, result) => {
        if (err) {
            console.log("DATABASE ERROR:");
            console.dir(err, { depth: null });

            return res.status(500).json({
                message: "Database test failed!",
                error: JSON.stringify(
                    err,
                    Object.getOwnPropertyNames(err)
                )
            });
        }

        res.status(200).json({
            message: "Database connection is working!",
            result: result
        });
    });
});

// SERVER START
const PORT = process.env.APP_PORT || 3000;

app.listen(PORT, () => {
    console.log(
        `MoneyManager API running on port http://localhost:${PORT}`
    );
});
