import AuthProvider from "../models/authProvider.js";

export const findProviderIdentity = ({ provider, providerUserId }) =>
    AuthProvider.findOne({ provider, providerUserId });

export const createProviderIdentity = values => AuthProvider.create(values);
