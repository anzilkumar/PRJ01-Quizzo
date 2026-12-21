import EmailChange from "../models/emailChange.js";

const VALID_TRANSITIONS = new Map([
    ["current_email_pending", new Set(["current_email_verified"])],
    ["current_email_verified", new Set(["new_email_pending"])],
    ["new_email_pending", new Set(["current_email_verified", "new_email_verified"])],
]);

export const createEmailChange = (values, session) => session
    ? EmailChange.create([values], { session }).then(([operation]) => operation)
    : EmailChange.create(values);

export const findEmailChangeByOperationAndOwner = ({ operationId, userId, session }) => {
    let query = EmailChange.findOne({ operationId, userId }).select("+newEmailRequestId");
    if (session) query = query.session(session);
    return query;
};

export const findActiveEmailChangeForUser = ({ userId, now = new Date(), session }) => {
    let query = EmailChange.findOne({ activeUserId: userId, state: { $in: ["current_email_pending", "current_email_verified", "new_email_pending", "new_email_verified"] }, expiresAt: { $gt: now } }).select("+newEmailRequestId").sort({ createdAt: -1 });
    if (session) query = query.session(session);
    return query;
};

export const finishNewEmailRequest = ({ operationId, userId, requestId, now = new Date() }) => EmailChange.updateOne(
    { operationId, userId, state: "new_email_pending", expiresAt: { $gt: now }, activeUserId: userId, newEmailRequestId: requestId },
    { $set: { newEmailRequestId: null }, $inc: { version: 1 } },
);

export const transitionEmailChange = ({ operationId, userId, expectedState, nextState, expectedValues = {}, values = {}, now = new Date(), session }) => {
    if (!VALID_TRANSITIONS.get(expectedState)?.has(nextState)) throw new Error(`Invalid email change state transition: ${expectedState} -> ${nextState}`);
    return EmailChange.updateOne(
        { operationId, userId, state: expectedState, expiresAt: { $gt: now }, activeUserId: userId, ...expectedValues },
        { $set: { ...values, state: nextState }, $inc: { version: 1 } },
        { session, runValidators: true },
    );
};

export const completeEmailChange = ({ operationId, userId, now, session }) =>
    EmailChange.updateOne(
        { operationId, userId, state: "new_email_verified", expiresAt: { $gt: now }, activeUserId: userId },
        { $set: { state: "completed", activeUserId: null, completedAt: now, newEmailRequestId: null }, $inc: { version: 1 } },
        { session, runValidators: true },
    );

export const cancelEmailChangeOperation = ({ operationId, userId, now, session }) => {
    const checkedAt = new Date();
    return EmailChange.updateOne(
        { operationId, userId, state: { $in: ["current_email_pending", "current_email_verified", "new_email_pending", "new_email_verified"] }, expiresAt: { $gt: checkedAt }, activeUserId: userId },
        { $set: { state: "cancelled", activeUserId: null, cancelledAt: now, newEmailRequestId: null }, $inc: { version: 1 } },
        { session, runValidators: true },
    );
};

export const expireEmailChangeOperation = ({ operationId, userId, now = new Date(), session }) =>
    EmailChange.updateOne(
        { operationId, userId, state: { $in: ["current_email_pending", "current_email_verified", "new_email_pending", "new_email_verified"] }, expiresAt: { $lte: now }, activeUserId: userId },
        { $set: { state: "expired", activeUserId: null, newEmailRequestId: null }, $inc: { version: 1 } },
        { session, runValidators: true },
    );

export const expireEmailChangesForUser = ({ userId, now = new Date(), session }) =>
    EmailChange.updateMany(
        { userId, state: { $in: ["current_email_pending", "current_email_verified", "new_email_pending", "new_email_verified"] }, expiresAt: { $lte: now } },
        { $set: { state: "expired", activeUserId: null, newEmailRequestId: null }, $inc: { version: 1 } },
        { session },
    );

export const expireStaleEmailChanges = ({ now = new Date(), session }) => EmailChange.updateMany(
    { state: { $in: ["current_email_pending", "current_email_verified", "new_email_pending", "new_email_verified"] }, expiresAt: { $lte: now } },
    { $set: { state: "expired", activeUserId: null, newEmailRequestId: null }, $inc: { version: 1 } },
    { session },
);
