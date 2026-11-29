import express from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import promiseDb from '../dataBase.js';
import { requireAdmin, isAdminUser, parseJsonArray } from '../authMiddleware.js';

const router = express.Router();

const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 4;
const MAX_PASSWORD_BYTES = 72; // bcrypt ignores input beyond 72 bytes
const LEGACY_SHA256_PATTERN = /^[a-f0-9]{64}$/i;

// Explicit projection: password_hash must never leave the server.
const USER_COLUMNS = `
    u.id, u.full_name, u.mobile, u.email, u.username, u.role_id, u.company_name,
    u.status, u.created_at, u.login_time, u.logout_time,
    u.credit_limit_auth, u.max_disc_modify, u.all_location_access,
    u.authority, u.cost_price_access, u.price_modify,
    u.dashboard_access, u.invoice_post_access, u.privileges,
    r.role_name, r.permissions AS role_permissions
`;

function getConnection() {
    return promiseDb.promise ? promiseDb.promise().getConnection() : promiseDb;
}

function hashPassword(password) {
    return bcrypt.hash(password, BCRYPT_ROUNDS);
}

function sha256(password) {
    return crypto.createHash('sha256').update(password).digest('hex');
}

// Legacy accounts were stored as unsalted SHA-256. Verify those once and let the
// caller rehash to bcrypt on successful login.
async function verifyPassword(password, storedHash) {
    if (typeof storedHash !== 'string' || storedHash === '') {
        return { valid: false, needsRehash: false };
    }

    if (LEGACY_SHA256_PATTERN.test(storedHash)) {
        const candidate = Buffer.from(sha256(password), 'hex');
        const expected = Buffer.from(storedHash, 'hex');
        const valid = candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
        return { valid, needsRehash: valid };
    }

    return { valid: await bcrypt.compare(password, storedHash), needsRehash: false };
}

function validatePassword(password) {
    if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
        return `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`;
    }
    if (Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES) {
        return `Password must be at most ${MAX_PASSWORD_BYTES} bytes long.`;
    }
    return null;
}

function generateSessionToken() {
    return crypto.randomBytes(64).toString('hex');
}

function toUserResponse(row) {
    return {
        id: row.id,
        full_name: row.full_name,
        mobile: row.mobile,
        email: row.email,
        username: row.username,
        role: row.role_name || null,
        role_name: row.role_name || null, // kept for the existing User Access screen
        role_id: row.role_id,
        company_name: row.company_name,
        status: row.status,
        created_at: row.created_at,
        login_time: row.login_time,
        logout_time: row.logout_time,
        credit_limit_auth: !!row.credit_limit_auth,
        max_disc_modify: !!row.max_disc_modify,
        all_location_access: !!row.all_location_access,
        authority: !!row.authority,
        cost_price_access: !!row.cost_price_access,
        price_modify: !!row.price_modify,
        dashboard_access: !!row.dashboard_access,
        invoice_post_access: !!row.invoice_post_access,
        privileges: parseJsonArray(row.privileges),
        is_admin: isAdminUser({ role: row.role_name, permissions: parseJsonArray(row.role_permissions) })
    };
}

// POST /api/users/login — public
router.post("/login", async (req, res) => {
    const { username, password } = req.body || {};

    if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
        return res.status(400).json({ success: false, message: "Username and password required." });
    }

    let connection;
    try {
        connection = await getConnection();
        // 1. Look the account up by username, then verify the hash in constant time.
        const [users] = await connection.query(`
            SELECT u.id, u.username, u.status, u.password_hash, r.role_name, r.permissions,
                   u.credit_limit_auth, u.max_disc_modify, u.all_location_access,
                   u.authority, u.cost_price_access, u.price_modify,
                   u.dashboard_access, u.invoice_post_access, u.privileges
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE u.username = ?
        `, [username.trim()]);

        if (users.length === 0) {
            return res.status(401).json({ success: false, message: "Invalid username or password." });
        }

        const user = users[0];
        const { valid, needsRehash } = await verifyPassword(password, user.password_hash);
        if (!valid) {
            return res.status(401).json({ success: false, message: "Invalid username or password." });
        }

        if (user.status === 'SUSPENDED') {
            return res.status(403).json({ success: false, message: "Account is currently suspended." });
        }

        // 2. Upgrade legacy SHA-256 hashes transparently.
        if (needsRehash) {
            await connection.query("UPDATE users SET password_hash = ? WHERE id = ?", [await hashPassword(password), user.id]);
        }

        // 3. Generate new session token natively
        const token = generateSessionToken();
        const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000); // 24 hours expiry

        // Clear old sessions for security
        await connection.query("DELETE FROM user_sessions WHERE user_id = ?", [user.id]);

        await connection.query(`
            INSERT INTO user_sessions (user_id, session_token, expires_at)
            VALUES (?, ?, ?)
        `, [user.id, token, expiresAt]);

        const permissions = parseJsonArray(user.permissions);
        res.json({
            success: true,
            token,
            user: {
                id: user.id,
                username: user.username,
                role: user.role_name,
                credit_limit_auth: !!user.credit_limit_auth,
                max_disc_modify: !!user.max_disc_modify,
                all_location_access: !!user.all_location_access,
                authority: !!user.authority,
                cost_price_access: !!user.cost_price_access,
                price_modify: !!user.price_modify,
                dashboard_access: !!user.dashboard_access,
                invoice_post_access: !!user.invoice_post_access,
                privileges: parseJsonArray(user.privileges),
                is_admin: isAdminUser({ role: user.role_name, permissions })
            }
        });
    } catch (e) {
        console.error("Login Engine Error:", e);
        res.status(500).json({ success: false, message: "Unable to process login right now." });
    } finally {
        if (connection && connection.release) connection.release();
    }
});

// POST /api/users/logout
router.post("/logout", async (req, res) => {
    const authHeader = req.headers.authorization;
    if (!authHeader) return res.json({ success: true });

    const token = authHeader.split(' ')[1];
    if (!token) return res.json({ success: true });

    let connection;
    try {
        connection = await getConnection();
        await connection.query("DELETE FROM user_sessions WHERE session_token = ?", [token]);
        res.json({ success: true, message: "Logged out successfully." });
    } catch (e) {
        console.error("Logout Error:", e);
        res.status(500).json({ success: false, message: "Unable to process logout right now." });
    } finally {
        if (connection && connection.release) connection.release();
    }
});

// GET /api/users/me — returns fresh permissions for the currently logged-in user
router.get("/me", async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const [rows] = await connection.query(`
            SELECT ${USER_COLUMNS}
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE u.id = ?
        `, [req.user.id]);

        if (rows.length === 0) return res.status(404).json({ success: false, message: "User not found." });

        res.json({ success: true, user: toUserResponse(rows[0]) });
    } catch (e) {
        console.error("Profile Error:", e);
        res.status(500).json({ success: false, message: "Unable to load profile right now." });
    } finally {
        if (connection && connection.release) connection.release();
    }
});

// ---- Everything below manages accounts or roles: administrators only ----
router.use(requireAdmin);

// GET /api/users/roles
router.get("/roles", async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const [roles] = await connection.query("SELECT id, role_name FROM roles ORDER BY role_name");
        res.json(roles);
    } catch (e) {
        console.error("Roles Error:", e);
        res.status(500).json({ success: false, message: "Unable to load roles right now." });
    } finally {
        if (connection && connection.release) connection.release();
    }
});

// GET /api/users
router.get("/", async (req, res) => {
    let connection;
    try {
        connection = await getConnection();
        const [users] = await connection.query(`
            SELECT ${USER_COLUMNS}
            FROM users u
            LEFT JOIN roles r ON u.role_id = r.id
            ORDER BY u.id DESC
        `);
        res.json(users.map(toUserResponse));
    } catch (e) {
        console.error("User List Error:", e);
        res.status(500).json({ success: false, message: "Unable to load users right now." });
    } finally {
        if (connection && connection.release) connection.release();
    }
});

// POST /api/users
router.post("/", async (req, res) => {
    const payload = req.body || {};

    if (typeof payload.username !== 'string' || payload.username.trim() === '') {
        return res.status(400).json({ success: false, message: "Username is required." });
    }
    const passwordError = validatePassword(payload.password);
    if (passwordError) {
        return res.status(400).json({ success: false, message: passwordError });
    }

    let connection;
    try {
        connection = await getConnection();
        const hashedPassword = await hashPassword(payload.password);
        await connection.query(`
            INSERT INTO users (
                full_name, mobile, email, role_id, username, password_hash,
                login_time, logout_time, company_name,
                credit_limit_auth, max_disc_modify,
                all_location_access, authority, cost_price_access,
                price_modify, dashboard_access, invoice_post_access, privileges
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `, [
            payload.full_name, payload.mobile || null, payload.email || null, payload.role_id,
            payload.username.trim(), hashedPassword,
            payload.login_time || '09:00 AM', payload.logout_time || '05:30 PM', payload.company_name || 'Head Office',
            payload.credit_limit_auth ? 1 : 0, payload.max_disc_modify ? 1 : 0,
            payload.all_location_access ? 1 : 0, payload.authority ? 1 : 0, payload.cost_price_access ? 1 : 0,
            payload.price_modify ? 1 : 0,
            payload.dashboard_access ? 1 : 0, payload.invoice_post_access ? 1 : 0,
            payload.privileges ? JSON.stringify(payload.privileges) : JSON.stringify([])
        ]);
        res.json({ success: true, message: "User successfully created." });
    } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ success: false, message: "Username already exists." });
        }
        console.error("User Create Error:", e);
        res.status(500).json({ success: false, message: "Unable to create the user right now." });
    } finally {
        if (connection && connection.release) connection.release();
    }
});

// PUT /api/users/:id
router.put("/:id", async (req, res) => {
    const payload = req.body || {};
    const userId = Number.parseInt(req.params.id, 10);

    if (!Number.isInteger(userId) || userId <= 0) {
        return res.status(400).json({ success: false, message: "Invalid user id." });
    }
    if (typeof payload.username !== 'string' || payload.username.trim() === '') {
        return res.status(400).json({ success: false, message: "Username is required." });
    }
    if (payload.password !== undefined && payload.password !== '') {
        const passwordError = validatePassword(payload.password);
        if (passwordError) {
            return res.status(400).json({ success: false, message: passwordError });
        }
    }

    let connection;
    try {
        connection = await getConnection();
        const [result] = await connection.query(`
            UPDATE users SET
                full_name = ?, mobile = ?, email = ?, role_id = ?, username = ?,
                login_time = ?, logout_time = ?, company_name = ?,
                credit_limit_auth = ?, max_disc_modify = ?,
                all_location_access = ?, authority = ?, cost_price_access = ?,
                price_modify = ?, dashboard_access = ?, invoice_post_access = ?, privileges = ?
            WHERE id = ?
        `, [
            payload.full_name, payload.mobile || null, payload.email || null, payload.role_id, payload.username.trim(),
            payload.login_time, payload.logout_time, payload.company_name,
            payload.credit_limit_auth ? 1 : 0, payload.max_disc_modify ? 1 : 0,
            payload.all_location_access ? 1 : 0, payload.authority ? 1 : 0, payload.cost_price_access ? 1 : 0,
            payload.price_modify ? 1 : 0,
            payload.dashboard_access ? 1 : 0, payload.invoice_post_access ? 1 : 0,
            payload.privileges ? JSON.stringify(payload.privileges) : JSON.stringify([]),
            userId
        ]);

        if (result.affectedRows === 0) {
            return res.status(404).json({ success: false, message: "User not found." });
        }

        // Optional password reset: rehash with bcrypt and drop that user's live sessions.
        if (payload.password) {
            await connection.query("UPDATE users SET password_hash = ? WHERE id = ?", [await hashPassword(payload.password), userId]);
            await connection.query("DELETE FROM user_sessions WHERE user_id = ?", [userId]);
        }

        res.json({ success: true, message: "User successfully updated." });
    } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') {
            return res.status(400).json({ success: false, message: "Username already exists." });
        }
        console.error("User Update Error:", e);
        res.status(500).json({ success: false, message: "Unable to update the user right now." });
    } finally {
        if (connection && connection.release) connection.release();
    }
});

export default router;
