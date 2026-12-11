import { Router } from "express";

import { noStore } from "../middlewares/requireUser.js";

import passwordController from "../controllers/passwordController.js";

const router = Router();

router.get("/forgot-password", noStore, passwordController.getForgotPassword);
router.get("/verify-code", noStore, passwordController.getVerifyCode);
router.get("/verify-code/status", noStore, passwordController.getForgotPasswordOtpState);
router.post("/verify-code/resend", noStore, passwordController.postResendForgotPasswordOtp);
router.post("/verify-code/cancel", noStore, passwordController.postCancelForgotPasswordOtp);
router.get("/change-password", noStore, passwordController.getChangePassword);
router.post("/forgot-password", noStore, passwordController.postForgotPassword);
router.post("/verify-code", noStore, passwordController.postVerifyCode);
router.post("/change-password", noStore, passwordController.postChangePassword);

export default router;
