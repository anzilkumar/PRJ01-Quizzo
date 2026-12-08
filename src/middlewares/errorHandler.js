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

const errorHandler = async (err, req, res, next) => {
    if (res.headersSent) {
        return next(err);
    }

    const statusCode = err.status || err.statusCode || 500;
    const isProduction = process.env.NODE_ENV === "production";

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
