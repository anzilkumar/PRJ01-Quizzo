import Admin from "../models/admin.js";
import { ADMIN_COOKIE_NAME, clearAdminCookie, readCookie, verifyAdminAuthToken } from "../utils/adminAuthToken.js";

const getAuthenticatedAdmin = async (req, res) => {
    const token = readCookie(req, ADMIN_COOKIE_NAME);
    if (!token) return null;

    let payload;
    try { payload = verifyAdminAuthToken(token); }
    catch {
        clearAdminCookie(res);
        return null;
    }

    if (payload?.role !== "admin" || typeof payload.sub !== "string" || !payload.iat) {
        clearAdminCookie(res);
        return null;
    }

    const admin = await Admin.findById(payload.sub).select("name email passwordChangedAt").lean();
    const changedAt = admin?.passwordChangedAt?.getTime?.();
    if (!admin || (changedAt && payload.iat * 1000 < changedAt)) {
        clearAdminCookie(res);
        return null;
    }

    req.admin = { id: admin._id.toString(), email: admin.email, name: admin.name };
    res.locals.authenticatedAdminName = admin.name;
    return admin;
};

export const redirectAuthenticatedAdmin = async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
        const admin = await getAuthenticatedAdmin(req, res);
        return admin ? res.redirect("/admin/dashboard") : next();
    } catch (error) {
        return next(error);
    }
};

const requireAdmin = async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
        const admin = await getAuthenticatedAdmin(req, res);
        return admin ? next() : res.redirect("/admin");
    } catch (error) {
        return next(error);
    }
};

export default requireAdmin;
