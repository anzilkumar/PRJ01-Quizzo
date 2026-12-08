const login = (req, res) => {
    res.render("pages/admin/auth/login");
};

const forgotPassword = (req, res) => {
    res.render("pages/admin/auth/forgot-password");
};

const verifyCode = (req, res) => {
    res.render("pages/admin/auth/verify-code");
};

const changePassword = (req, res) => {
    res.render("pages/admin/auth/change-password");
};

const profile = (req, res) =>
    res.render("pages/admin/account/profile", {
        page: {
            title: "Profile",
            nav: "profile",
            eyebrow: "ACCOUNT SETTINGS",
            intro: "Manage your admin account details.",
        },
        adminProfile: { name: null, email: null },
    });

const dashboard = (req, res) =>
    res.render("pages/admin/dashboard/main-hero", {
        page: {
            title: "Overview",
            nav: "overview",
            eyebrow: "WORKSPACE OVERVIEW",
            intro: "Monitor the Quizzo workspace.",
        },
        statistics: {},
        revenueSeries: [],
        recentActivity: [],
        focusItems: [],
    });

const listPage = (res, page, columns) =>
    res.render("pages/admin/list", {
        page: { ...page, columns, rows: [], type: page.type || page.nav },
    });

const quizzes = (req, res) =>
    listPage(
        res,
        {
            title: "Quizzes",
            nav: "quizzes",
            eyebrow: "QUIZ MANAGEMENT",
            intro: "Manage, monitor and organize your quizzes.",
            type: "quizzes",
        },
        ["Quiz", "Category", "Questions", "Status"],
    );

const users = (req, res) =>
    res.render("pages/admin/list", {
        page: {
            title: "Users",
            nav: "users",
            eyebrow: "USER MANAGEMENT",
            intro: "Manage and monitor registered users.",
            type: "users",
        },
        users: [],
    });

const competitions = (req, res) =>
    listPage(
        res,
        {
            title: "Contests",
            nav: "contests",
            eyebrow: "CONTEST MANAGEMENT",
            intro: "Manage and monitor platform contests.",
            type: "competitions",
        },
        ["Contest", "Participants", "Schedule", "Status"],
    );

const categories = (req, res) =>
    listPage(
        res,
        {
            title: "Categories",
            nav: "categories",
            eyebrow: "CATEGORY DIRECTORY",
            intro: "Browse the categories used across Quizzo.",
            type: "categories",
        },
        ["Category", "Description", "Status"],
    );

const certificates = (req, res) =>
    listPage(
        res,
        {
            title: "Certificates",
            nav: "certificates",
            eyebrow: "CERTIFICATE DIRECTORY",
            intro: "View certificate records and their current status.",
            type: "certificates",
        },
        ["Certificate", "Recipient", "Issued", "Status"],
    );

const feedback = (req, res) =>
    listPage(
        res,
        {
            title: "Feedback and Complaints",
            nav: "feedback",
            eyebrow: "COMMUNITY FEEDBACK",
            intro: "Browse feedback and complaint submissions.",
            type: "feedback",
        },
        ["Subject", "Submitted by", "Date", "Status"],
    );

const sales = (req, res) =>
    res.render("pages/admin/sales-revenue/main-hero", {
        page: {
            title: "Sales & Revenue",
            nav: "sales",
            eyebrow: "FINANCIAL OVERVIEW",
            intro: "Monitor revenue, transactions and financial performance.",
        },
        summary: {},
        revenueSeries: [],
        transactions: [],
    });

const quizDetail = (req, res) =>
    res.render("pages/admin/detail", {
        page: {
            title: "Quiz Details",
            nav: "quizzes",
            kind: "quiz",
            eyebrow: "QUIZ MANAGEMENT",
            intro: "View and manage quiz information.",
            fields: [
                ["Category", "—"],
                ["Questions", "—"],
                ["Status", "—"],
            ],
            recordId: req.params.id,
        },
    });

const userDetail = (req, res) =>
    res.render("pages/admin/detail", {
        page: {
            title: "User Details",
            nav: "users",
            kind: "user",
            eyebrow: "USER MANAGEMENT",
            intro: "View and manage user information.",
            fields: [
                ["Email", "—"],
                ["Joined", "—"],
                ["Status", "—"],
            ],
            recordId: req.params.id,
        },
    });

const competitionDetail = (req, res) =>
    res.render("pages/admin/detail", {
        page: {
            title: "Competition Details",
            nav: "contests",
            kind: "competition",
            eyebrow: "COMPETITION MANAGEMENT",
            intro: "View and manage competition information.",
            fields: [
                ["Participants", "—"],
                ["Schedule", "—"],
                ["Status", "—"],
            ],
            recordId: req.params.id,
        },
    });

const form = (type, title, nav, req, res) =>
    res.render("pages/admin/form", {
        page: {
            title,
            nav,
            kind: type,
            eyebrow: `${type.toUpperCase()} MANAGEMENT`,
            intro: `${title} and manage ${type} information.`,
        },
        type,
        categories: [],
    });

const quizForm = (req, res) =>
    form(
        "quiz",
        req.path.endsWith("/new") ? "Create a Quiz" : "Edit a Quiz",
        "quizzes",
        req,
        res,
    );

const competitionForm = (req, res) =>
    form(
        "competition",
        req.path.endsWith("/new")
            ? "Create a Competition"
            : "Edit a Competition",
        "contests",
        req,
        res,
    );

export default {
    login,
    forgotPassword,
    verifyCode,
    changePassword,
    profile,
    dashboard,

    quizzes,
    users,
    competitions,
    categories,
    certificates,
    feedback,
    sales,
    quizDetail,
    userDetail,
    competitionDetail,
    quizForm,
    competitionForm,
};
