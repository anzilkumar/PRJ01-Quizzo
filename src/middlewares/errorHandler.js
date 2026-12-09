import { getAuthenticatedUser } from "./requireUser.js";

const notFoundHandler = (req, res, next) => {
    const error = new Error(`Route not found: ${req.originalUrl}`);
    error.status = 404;
    next(error);
};

const getSafePreviousPath = (req) => {
    const referer = req.get("referer");
    const requestHost = req.get("host");
    if (!referer || !requestHost) return null;

    try {
        const previousUrl = new URL(referer);
        if (previousUrl.host.toLowerCase() !== requestHost.toLowerCase()) {
            return null;
        }

        const currentPath = (req.originalUrl || req.url || "/").split("?")[0];
        if (previousUrl.pathname === currentPath) return null;

        const path = `${previousUrl.pathname}${previousUrl.search}`;
        if (!path.startsWith("/") || path.startsWith("//")) return null;
        return path;
    } catch {
        return null;
    }
};

const getSafePreviousAdminPath = (req) => {
    const path = getSafePreviousPath(req);
    if (!path) return null;
    const pathname = path.split("?")[0];
    return pathname === "/admin" || pathname.startsWith("/admin/")
        ? path
        : null;
};

const errorHandler = async (err, req, res, next) => {
    if (res.headersSent) {
        return next(err);
    }

    const statusCode = err.status || err.statusCode || 500;
    const isProduction = process.env.NODE_ENV === "production";

    const requestPath = (req.originalUrl || req.path || "").split("?")[0];
    const isAdminLoginApi = req.method === "POST" && requestPath === "/admin";
    if (isAdminLoginApi) {
        const message = statusCode === 400
            ? "Invalid sign-in request. Please check the form and try again."
            : statusCode === 404
              ? "Invalid email or password."
              : "Unable to sign in right now. Please try again.";
        console.error("Admin login request failed:", { statusCode });
        return res.status(statusCode).json({ success: false, message });
    }

    const message =
        statusCode === 404
            ? "The requested page could not be found."
            : isProduction
              ? "Something went wrong. Please try again later."
              : err.message || "Internal server error.";

    const errorPage = statusCode === 404 ? "404" : "500";

    const isAdmin = /^\/admin(?:\/|$)/.test(req.originalUrl.split("?")[0]);
    let goBackUrl = "/";

    if (!isAdmin) {
        let user = null;
        try {
            user = await getAuthenticatedUser(req, res);
        } catch {
            // Keep the error page available if the auth lookup is unavailable.
        }

        if (user) {
            goBackUrl = getSafePreviousPath(req) || "/";
        }
        res.set("Cache-Control", "no-store");
    } else {
        goBackUrl = getSafePreviousAdminPath(req) || "/admin/overview";
    }

    console.error("Application error:", { statusCode });

    return res
        .status(statusCode)
        .render(`pages/errors/${errorPage}`, {
            statusCode,
            message,
            isAdmin,
            goBackUrl,
        });
};

export { notFoundHandler, errorHandler };
