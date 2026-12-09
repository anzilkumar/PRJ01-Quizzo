import mongoose from 'mongoose';

const adminSchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: true,
            trim: true,
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim: true
        },

        password: {
            type: String,
            select: false,
            required: true,
        },

        profilePicture: {
            type: String,
            default: null,
        },

        profilePicturePublicId: {
            type: String,
            default: null,
        },

        lastLoginAt: {
            type: Date,
            default: null,
        },

        passwordChangedAt: {
            type: Date,
            default: null,
        },
    },
    {timestamps: true},
);

const Admin = mongoose.model("Admin", adminSchema);

export default Admin;