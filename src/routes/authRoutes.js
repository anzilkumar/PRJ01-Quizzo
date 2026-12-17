import { Router } from "express";

import requireUser, { noStore, redirectAuthenticatedUser } from "../middlewares/requireUser.js";

import authController from "../controllers/authController.js";
import emailChangeController from "../controllers/emailChangeController.js";
import passwordController from "../controllers/passwordController.js";
import googleAuthController from "../controllers/googleAuthController.js";

const router = Router();

router.get("/auth/google", googleAuthController.startGoogleAuth);
router.get("/auth/google/callback", googleAuthController.googleCallback);
router.get("/", redirectAuthenticatedUser, authController.getLogin);
router.post("/", authController.postLogin);
router.get("/signup", noStore, redirectAuthenticatedUser, authController.getSignup);
router.post("/signup", authController.postSignup);
router.get("/verify-email", noStore, redirectAuthenticatedUser, authController.getVerifyEmail);
router.get("/verify-email/status", noStore, authController.getEmailOtpState);
router.post("/verify-email/resend", noStore, authController.postResendEmailOtp);
router.post("/verify-email/cancel", noStore, authController.postCancelEmailOtp);
router.post("/verify-email", authController.postVerifyEmail);
router.get("/home", requireUser, authController.getHome);

router.get("/contest", requireUser, authController.getContest);
router.get("/quiz", requireUser, authController.getQuiz);

router.get("/profile", requireUser, authController.getProfile);
router.get("/profile/edit", requireUser, authController.getEditProfile);
router.patch("/profile/edit", requireUser, authController.postEditProfile);
router.get("/profile/change-email", requireUser, emailChangeController.getPage);
router.post("/profile/change-email/start", requireUser, emailChangeController.postStart);
router.post("/profile/change-email/verify-current", requireUser, emailChangeController.postVerifyCurrent);
router.post("/profile/change-email/send-new", requireUser, emailChangeController.postSendNew);
router.post("/profile/change-email/verify-new", requireUser, emailChangeController.postVerifyNew);
router.post("/profile/change-email/confirm", requireUser, emailChangeController.postConfirm);
router.post("/profile/change-email/resend", requireUser, emailChangeController.postResend);
router.post("/profile/change-email/cancel", requireUser, emailChangeController.postCancel);
router.get("/profile/change-password", requireUser, authController.getProfileChangePassword);
router.patch("/profile/change-password", requireUser, authController.postProfileChangePassword);
router.post("/profile/change-password/start", requireUser, passwordController.postStartProfilePasswordChange);
router.post("/profile/change-password/resend", requireUser, passwordController.postResendProfilePasswordOtp);
router.post("/profile/change-password/verify", requireUser, passwordController.postVerifyProfilePasswordOtp);
router.post("/profile/change-password/confirm", requireUser, passwordController.postConfirmProfilePasswordChange);
router.post("/logout", authController.logout);

export default router;
