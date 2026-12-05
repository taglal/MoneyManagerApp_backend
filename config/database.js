const mysql = require("mysql");
require("dotenv").config();

const database = mysql.createPool({
    connectionLimit: 10,
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: Number(process.env.DB_PORT)
});

database.on("connection", (connection) => {
    console.log("New MySQL connection created!");
});

module.exports = database;