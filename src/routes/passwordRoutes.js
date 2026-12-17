import { Router } from "express";

import { noStore, optionalUser } from "../middlewares/requireUser.js";

import passwordController from "../controllers/passwordController.js";

const router = Router();

router.get("/forgot-password", noStore, optionalUser, passwordController.getForgotPassword);
router.get("/verify-code", noStore, optionalUser, passwordController.getVerifyCode);
router.get("/verify-code/status", noStore, optionalUser, passwordController.getForgotPasswordOtpState);
router.post("/verify-code/resend", noStore, optionalUser, passwordController.postResendForgotPasswordOtp);
router.post("/verify-code/cancel", noStore, optionalUser, passwordController.postCancelForgotPasswordOtp);
router.get("/change-password", noStore, optionalUser, passwordController.getChangePassword);
router.post("/forgot-password", noStore, optionalUser, passwordController.postForgotPassword);
router.post("/verify-code", noStore, optionalUser, passwordController.postVerifyCode);
router.post("/change-password", noStore, optionalUser, passwordController.postChangePassword);

export default router;
