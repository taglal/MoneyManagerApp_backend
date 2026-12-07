const express = require("express");
const cors = require("cors");
require("dotenv").config();
const categoriesRoutes = require("./routes/categories");
const accountsRoutes = require("./routes/accounts");
const usersRoutes = require("./routes/users");
const database = require("./config/database");
const app = express();

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api/users", usersRoutes);
app.use("/api/accounts", accountsRoutes);
app.use("/api/categories", categoriesRoutes);

app.get("/", (req, res) => {
    res.status(200).send("MoneyManager API is running!");
});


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

const PORT = process.env.APP_PORT;

app.listen(PORT, () => {
    console.log(`MoneyManager API running on port http://localhost:${PORT}`);
});
