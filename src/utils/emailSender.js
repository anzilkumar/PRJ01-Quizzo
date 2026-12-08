import nodemailer from "nodemailer";
import generateOtpEmail from "./otpEmailTemplate.js";

const OTP_EMAIL_SUBJECT = "Quizzo account security code";

const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
        user: process.env.EMAIL_USER,
        pass: process.env.EMAIL_PASS,
    },
});

const sendOtpEmail = async (email, otp, options = {}) => {
    if (!process.env.EMAIL_USER?.trim() || !process.env.EMAIL_PASS?.trim()) {
        const error = new Error("Email sender configuration is missing.");
        error.code = "EMAIL_CONFIGURATION_MISSING";
        throw error;
    }

    try {
        const expiryMinutes = options.expiryMinutes || 5;

        const { html, text } = generateOtpEmail({
            otp,
            heading: options.heading,
            message: options.message,
            expiryMinutes,
            subject: OTP_EMAIL_SUBJECT,
            previewText: options.previewText,
        });
        const mailOptions = {
            from: `"Quizzo" <${process.env.EMAIL_USER}>`,
            to: email,
            subject: OTP_EMAIL_SUBJECT,
            text,
            html,
        };

        const info = await transporter.sendMail(mailOptions);
        return info;
    } catch (error) {
        const wrappedError = new Error(
            "Failed to send verification email. Please try again later.",
            { cause: error },
        );

        if (
            typeof error?.code === "string" &&
            /^[A-Z0-9_-]{1,40}$/.test(error.code)
        ) {
            wrappedError.code = error.code;
        }

        throw wrappedError;
    }
};

export default sendOtpEmail;
