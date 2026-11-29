export interface SessionUser {
    role?: string | null;
    is_admin?: boolean;
    dashboard_access?: boolean;
    credit_limit_auth?: boolean;
    max_disc_modify?: boolean;
    cost_price_access?: boolean;
}

export type AccessPrivilege = "dashboard_access" | "credit_limit_auth" | "max_disc_modify" | "cost_price_access";

export function getSessionUser(): SessionUser | null {
    const storedUser = localStorage.getItem("erp_user");
    if (!storedUser) return null;

    try {
        return JSON.parse(storedUser) as SessionUser;
    } catch {
        return null;
    }
}

export function hasAccess(user: SessionUser | null, privilege: AccessPrivilege): boolean {
    const role = user?.role?.toUpperCase();
    return user?.is_admin === true
        || role === "ADMIN"
        || role === "ADMINISTRATOR"
        || user?.[privilege] === true;
}

export function authHeaders(): Record<string, string> {
    const token = localStorage.getItem("erp_session");
    return token ? { Authorization: `Bearer ${token}` } : {};
}
