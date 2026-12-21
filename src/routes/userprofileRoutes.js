import { Router } from "express";

import requireUser from "../middlewares/requireUser.js";

import authController from "../controllers/authController.js";
import emailChangeController from "../controllers/emailChangeController.js";
import passwordController from "../controllers/passwordController.js";

const router = Router();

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

router.get("/profile/change-password", requireUser, passwordController.getProfilePasswordChange);
router.patch("/profile/change-password", requireUser, passwordController.postConfirmProfilePasswordChange);
router.post("/profile/change-password/start", requireUser, passwordController.postStartProfilePasswordChange);
router.post("/profile/change-password/resend", requireUser, passwordController.postResendProfilePasswordOtp);
router.post("/profile/change-password/verify", requireUser, passwordController.postVerifyProfilePasswordOtp);
router.post("/profile/change-password/confirm", requireUser, passwordController.postConfirmProfilePasswordChange);

export default router;
