import Admin from "../models/admin.js";

export const adminEmailExists = email => Admin.exists({ email });
export const adminExistsById = adminId => Admin.exists({ _id: adminId });

export const createAdmin = values => Admin.create(values);

export const findAdminByEmail = (email, { includePassword = false } = {}) => {
    let query = Admin.findOne({
        email: String(email || "")
            .trim()
            .toLowerCase(),
    });
    if (includePassword) query = query.select("+password");
    return query;
};

export const updateAdminPasswordForReset = ({ adminId, email, password, passwordChangedAt, session }) =>
    Admin.updateOne(
        { _id: adminId, email },
        { $set: { password, passwordChangedAt } },
        { session },
    );

export const saveAdmin = admin => admin.save();

export const findAdminWithPasswordById = id => Admin.findById(id).select("+password");

export const findAdminPasswordByIdAndEmail = (adminId, email, session) => {
    let query = Admin.findOne({ _id: adminId, email }).select("+password");
    if (session) query = query.session(session);
    return query;
};

export const findAdminProfileById = id => Admin.findById(id).lean();

export const findAdminAuthById = id => Admin.findById(id)
    .select("name email passwordChangedAt")
    .lean();
