
const express = require("express");
const router = express.Router();

const database = require("../config/database");
const sha1 = require("sha1");
const jwt = require("jsonwebtoken");

const auth = require("../middleware/auth");


// REGISZTRÁCIÓ
router.post("/register", (req, res) => {
    const { name, email, password, confirmPassword } = req.body;

    if (!name || !email || !password || !confirmPassword) {
        return res.status(400).json({
            message: "Please fill in all fields!"
        });
    }

    if (password.length < 6) {
        return res.status(400).json({
            message: "Password must be at least 6 characters!"
        });
    }

    if (password !== confirmPassword) {
        return res.status(400).json({
            message: "Passwords do not match!"
        });
    }

    const passwordHash = sha1(password);

    const sql = `
        INSERT INTO users (name, email, password_hash)
        VALUES (?, ?, ?)
    `;

    database.query(sql, [name, email, passwordHash], (err, result) => {
        if (err) {
            if (err.code === "ER_DUP_ENTRY") {
                return res.status(409).json({
                    message: "This email is already registered!"
                });
            }

            return res.status(500).json({
                message: "Registration failed!",
                error: err.message
            });
        }

        res.status(201).json({
            message: "Registration successful!",
            userId: result.insertId
        });
    });
});


// BEJELENTKEZÉS
router.post("/login", (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
        return res.status(400).json({
            message: "Email and password are required!"
        });
    }

    const sql = `
        SELECT id, name, email, password_hash
        FROM users
        WHERE email = ?
    `;

    database.query(sql, [email], (err, result) => {
        if (err) {
            return res.status(500).json({
                message: "Login failed!",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(401).json({
                message: "Invalid email or password!"
            });
        }

        const user = result[0];
        const passwordHash = sha1(password);

        if (passwordHash !== user.password_hash) {
            return res.status(401).json({
                message: "Invalid email or password!"
            });
        }

        const token = jwt.sign(
            {
                id: user.id,
                name: user.name,
                email: user.email
            },
            process.env.JWT_SECRET,
            { expiresIn: "1d" }
        );

        res.status(200).json({
            message: "Login successful!",
            token: token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email
            }
        });
    });
});


// FELHASZNÁLÓI PROFIL
router.get("/profile", auth, (req, res) => {
    const sql = `
        SELECT id, name, email, created_at, updated_at
        FROM users
        WHERE id = ?
    `;

    database.query(sql, [req.user.id], (err, result) => {
        if (err) {
            return res.status(500).json({
                message: "Profile loading failed!",
                error: err.message
            });
        }

        if (result.length === 0) {
            return res.status(404).json({
                message: "User not found!"
            });
        }

        res.status(200).json({
            message: "Profile loaded successfully!",
            user: result[0]
        });
    });
});

// FELHASZNÁLÓI PROFIL MÓDOSÍTÁSA
router.put("/profile", auth, (req, res) => {
    const { name, email } = req.body;

    if (!name || !email) {
        return res.status(400).json({
            message: "Name and email are required!"
        });
    }

    const sql = `
        UPDATE users
        SET name = ?, email = ?
        WHERE id = ?
    `;

    database.query(
        sql,
        [name, email, req.user.id],
        (err, result) => {

            if (err) {
                if (err.code === "ER_DUP_ENTRY") {
                    return res.status(409).json({
                        message: "This email is already registered!"
                    });
                }

                return res.status(500).json({
                    message: "Profile update failed!",
                    error: err.message
                });
            }

            if (result.affectedRows === 0) {
                return res.status(404).json({
                    message: "User not found!"
                });
            }

            res.status(200).json({
                message: "Profile updated successfully!"
            });
        }
    );
});

module.exports = router;
