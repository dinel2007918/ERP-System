import promiseDb from './dataBase.js';

// Unauthenticated routes. Only the login endpoint is public; every other /api route needs a session.
const PUBLIC_PATHS = new Set(['/users/login']);

export function parseJsonArray(value) {
    if (Array.isArray(value)) return value;
    if (typeof value !== 'string' || value.trim() === '') return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

// An account is an administrator when its role is ADMIN/ADMINISTRATOR
// or its role carries the ALL_ACCESS permission.
export function isAdminUser(user) {
    if (!user) return false;
    if (Array.isArray(user.permissions) && user.permissions.includes('ALL_ACCESS')) return true;
    const role = String(user.role || '').toUpperCase();
    return role === 'ADMIN' || role === 'ADMINISTRATOR';
}

export function hasUserAccess(user, privilege) {
    return isAdminUser(user) || user?.[privilege] === true;
}

export function hasPrivilege(user, privilege) {
    return isAdminUser(user) ||
        user?.[privilege] === true ||
        (Array.isArray(user?.privileges) && user.privileges.includes(privilege));
}

export const requirePrivilege = (...privileges) => (req, res, next) => {
    if (!privileges.some((privilege) => hasPrivilege(req.user, privilege))) {
        return res.status(403).json({ success: false, message: "Access Denied: Insufficient privileges." });
    }
    next();
};

export const requireAdmin = (req, res, next) => {
    if (!isAdminUser(req.user)) {
        return res.status(403).json({ success: false, message: "Access Denied: Administrator privileges required." });
    }
    next();
};

export const authenticateToken = async (req, res, next) => {
    // Note: Since mounted on /api, req.path strips /api natively.
    if (PUBLIC_PATHS.has(req.path)) {
        return next();
    }

    const authHeader = req.headers.authorization;
    if (!authHeader) {
        return res.status(401).json({ success: false, message: "Access Denied: Missing Authentication Bearer Token." });
    }

    const token = authHeader.split(' ')[1]; // Format: "Bearer <token>"
    if (!token) {
        return res.status(401).json({ success: false, message: "Access Denied: Malformed Authentication Token." });
    }

    let connection;
    try {
        connection = promiseDb.promise ? await promiseDb.promise().getConnection() : promiseDb;
        const [sessions] = await connection.query(`
            SELECT s.user_id, u.username, u.status, u.dashboard_access, u.invoice_post_access, u.privileges,
                   u.credit_limit_auth, u.max_disc_modify, u.cost_price_access,
                   r.role_name, r.permissions
            FROM user_sessions s
            JOIN users u ON s.user_id = u.id
            LEFT JOIN roles r ON u.role_id = r.id
            WHERE s.session_token = ? AND s.expires_at > NOW()
        `, [token]);

        if (sessions.length === 0) {
            return res.status(401).json({ success: false, message: "Session expired or invalid. Please strictly log in again." });
        }

        const session = sessions[0];

        // Suspending an account must take effect immediately, not at the next login.
        if (session.status === 'SUSPENDED') {
            await connection.query("DELETE FROM user_sessions WHERE session_token = ?", [token]);
            return res.status(403).json({ success: false, message: "Account is currently suspended." });
        }

        // Token validated successfully. Bind identity safely to the request layer:
        const permissions = parseJsonArray(session.permissions);
        req.user = {
            id: session.user_id,
            username: session.username,
            role: session.role_name || null,
            permissions,
            invoice_post_access: !!session.invoice_post_access,
            dashboard_access: !!session.dashboard_access,
            credit_limit_auth: !!session.credit_limit_auth,
            max_disc_modify: !!session.max_disc_modify,
            cost_price_access: !!session.cost_price_access,
            privileges: parseJsonArray(session.privileges),
            is_admin: isAdminUser({ role: session.role_name, permissions })
        };

        next();
    } catch (e) {
        console.error("Middleware Check Failure:", e);
        res.status(500).json({ success: false, message: "Internal Auth Middleware Failure." });
    } finally {
        if (connection && connection.release) connection.release();
    }
};
