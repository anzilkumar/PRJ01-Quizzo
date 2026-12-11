import { Router } from "express";

import authController from "../controllers/authController.js";
import googleAuthController from "../controllers/googleAuthController.js";
import requireUser, { noStore, redirectAuthenticatedUser } from "../middlewares/requireUser.js";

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
router.get("/profile/change-password", requireUser, authController.getProfileChangePassword);
router.post("/logout", authController.logout);

export default router;
