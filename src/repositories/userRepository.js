import User from "../models/user.js";

export const findActiveVerifiedUserById = id => User.findOne({
    _id: id,
    status: "active",
    isEmailVerified: true,
})
    .select("name email profilePicture referralCode walletBalance performance")
    .lean();

export const updateActiveVerifiedUserLastLogin = userId => User.updateOne(
    { _id: userId, status: "active", isEmailVerified: true },
    { $set: { lastLoginAt: new Date() } },
);

export const updateActiveVerifiedUserProfile = (userId, name) => User.findOneAndUpdate(
    { _id: userId, status: "active", isEmailVerified: true },
    { $set: { name } },
    {
        new: true,
        runValidators: true,
        select: "name email profilePicture referralCode walletBalance performance",
    },
).lean();

export const findUserByEmailForLogin = email => User.findOne({ email }).select("+password");

export const findUserBySignupEmail = email => User.findOne({ email });

export const createPendingUser = ({ name, email, password }) => User.create({ name, email, password });

export const deletePendingUnverifiedUserById = id => User.deleteOne({
    _id: id,
    status: "pending",
    isEmailVerified: false,
});

export const findActiveVerifiedUserByEmail = email => User.findOne({
    email,
    status: "active",
    isEmailVerified: true,
});

export const countUsers = filter => User.countDocuments(filter);

export const aggregateUserStatusCounts = () => User.aggregate([
    { $match: { isEmailVerified: true, status: { $in: ["active", "suspended", "deactivated"] } } },
    { $group: { _id: "$status", count: { $sum: 1 } } },
]);

export const findAdminUserListing = ({ filter, sort, skip, limit }) => User.find(filter)
    .select("name email status performance createdAt")
    .sort(sort)
    .skip(skip)
    .limit(limit)
    .lean();

export const findAdminUserDetail = id => User.findOne({
    _id: id,
    isEmailVerified: true,
    status: { $in: ["active", "suspended", "deactivated"] },
})
    .select("name email status profilePicture referralCode referredBy walletBalance performance createdAt lastLoginAt")
    .lean();

export const countUsersReferredBy = userId => User.countDocuments({ referredBy: userId });

export const findUserReferrerName = userId => User.findById(userId)
    .select("name")
    .lean();

export const findActiveVerifiedUserForPasswordRecovery = (userId, includePassword = false) =>
    User.findOne({ _id: userId, status: "active", isEmailVerified: true })
        .select(includePassword ? "email +password" : "email");

export const findPasswordRecoveryUserByEmail = email => User.findOne({
    email,
    $or: [
        { status: "active", isEmailVerified: true },
        { status: "pending", isEmailVerified: false },
    ],
    password: { $exists: true, $ne: null },
}).select("+password");

export const updateUserPasswordIfUnchanged = ({ userId, currentPassword, password, changedAt }) =>
    User.updateOne(
        { _id: userId, password: currentPassword, status: "active" },
        { $set: { password, passwordChangedAt: changedAt } },
    );

export const findActiveVerifiedUserWithPasswordById = userId =>
    User.findOne({ _id: userId, status: "active", isEmailVerified: true })
        .select("email status isEmailVerified +password");

export const findActiveVerifiedUserForProfilePassword = userId =>
    User.findOne({ _id: userId, status: "active", isEmailVerified: true })
        .select("email status isEmailVerified");

export const updateAuthenticatedPasswordChange = ({ userId, email, hashedPassword, changedAt, session }) =>
    User.updateOne(
        { _id: userId, email, status: "active", isEmailVerified: true, password: { $exists: true, $ne: null } },
        { $set: { password: hashedPassword, passwordChangedAt: changedAt } },
        { session },
    );

export const updateForgotPasswordReset = ({ userId, email, hashedPassword, session }) =>
    User.updateOne(
        {
            _id: userId,
            email,
            $or: [
                { status: "active", isEmailVerified: true },
                { status: "pending", isEmailVerified: false },
            ],
            password: { $exists: true, $ne: null },
        },
        { $set: { password: hashedPassword, passwordChangedAt: new Date() } },
        { session },
    );

export const findUserById = userId => User.findById(userId);

export const userExistsByEmail = email => User.exists({ email });

export const createGoogleUser = ({ name, email, profilePicture, status, isEmailVerified, emailVerifiedAt }) =>
    User.create({ name, email, profilePicture, status, isEmailVerified, emailVerifiedAt });

export const deleteGoogleUserById = userId => User.deleteOne({ _id: userId });

export const assignReferralCodeIfMissing = (userId, code) => User.updateOne(
    {
        _id: userId,
        status: "active",
        isEmailVerified: true,
        $or: [
            { referralCode: null },
            { referralCode: { $exists: false } },
            { referralCode: "" },
        ],
    },
    { $set: { referralCode: code } },
);

export const findActiveVerifiedUserReferralCode = userId => User.findOne({
    _id: userId,
    status: "active",
    isEmailVerified: true,
})
    .select("referralCode")
    .lean();

export const referralCodeExists = (code, session) => {
    let query = User.exists({ referralCode: code });
    if (session) query = query.session(session);
    return query;
};

export const findEmailChangePageUser = id => User.findById(id).select("email emailChangeOperationId emailChangeOperationExpiresAt emailChangeProposedEmail");
export const findEmailChangeActiveUser = id => User.findOne({ _id: id, status: "active", isEmailVerified: true }).select("email");
export const reserveEmailChange = ({ userId, email, operationId, expiresAt }) => User.updateOne(
    { _id: userId, email, status: "active", isEmailVerified: true },
    { $set: { emailChangeOperationId: operationId, emailChangeOperationExpiresAt: expiresAt, emailChangeProposedEmail: null } },
);
export const findEmailChangeUser = id => User.findById(id).select("email emailChangeOperationId emailChangeOperationExpiresAt emailChangeProposedEmail status isEmailVerified");
export const emailExistsForAnotherUser = (email, userId) => User.exists({ email, _id: { $ne: userId } });
export const setEmailChangeProposedEmail = ({ userId, email, operationId, proposedEmail, now }) => User.updateOne(
    { _id: userId, email, emailChangeOperationId: operationId, emailChangeOperationExpiresAt: { $gt: now } },
    { $set: { emailChangeProposedEmail: proposedEmail } },
);
export const findEmailChangeConfirmationUser = ({ userId, now, session }) => User.findOne({
    _id: userId,
    status: "active",
    isEmailVerified: true,
    emailChangeOperationId: { $ne: null },
    emailChangeOperationExpiresAt: { $gt: now },
    emailChangeProposedEmail: { $type: "string", $ne: "" },
}).select("email emailChangeOperationId emailChangeOperationExpiresAt emailChangeProposedEmail").session(session);
export const findDuplicateEmailForConfirmation = ({ email, userId, session }) => User.findOne({ email, _id: { $ne: userId } }).select("_id").session(session).lean();
export const confirmEmailChange = ({ userId, email, operationId, proposedEmail, now, session }) => User.updateOne(
    { _id: userId, email, emailChangeOperationId: operationId, emailChangeProposedEmail: proposedEmail, emailChangeOperationExpiresAt: { $gt: now }, status: "active", isEmailVerified: true },
    { $set: { email: proposedEmail, emailChangeOperationId: null, emailChangeOperationExpiresAt: null, emailChangeProposedEmail: null } },
    { session, runValidators: true },
);
export const cancelEmailChange = userId => User.updateOne({ _id: userId }, { $set: { emailChangeOperationId: null, emailChangeOperationExpiresAt: null, emailChangeProposedEmail: null } });

export const findPendingUserForEmailVerification = email => User.findOne({ email, status: "pending", isEmailVerified: false }).select("+password");
export const findUserForForgotPasswordResend = email => User.findOne({
    email,
    $or: [
        { status: "active", isEmailVerified: true },
        { status: "pending", isEmailVerified: false },
    ],
    password: { $exists: true, $ne: null },
}).select("+password");
export const findPendingUserForActivation = ({ userId, email, session }) => User.findOne({ _id: userId, email, status: "pending", isEmailVerified: false }).select("referralCode").session(session);
export const activatePendingUserWithReferralCode = ({ userId, email, referralCode, verifiedAt, session }) => User.updateOne(
    { _id: userId, email, status: "pending", isEmailVerified: false },
    { $set: { status: "active", isEmailVerified: true, emailVerifiedAt: verifiedAt, referralCode } },
    { session },
);
