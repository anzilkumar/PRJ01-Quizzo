import { Router } from "express";

import requireAdmin, { redirectAuthenticatedAdmin } from "../middlewares/requireAdmin.js";

import adminController from "../controllers/adminController.js";

const router = Router();

router.get("/", redirectAuthenticatedAdmin, adminController.login);
router.post("/", adminController.postLogin);

router.get("/forgot-password", adminController.forgotPassword);
router.post("/forgot-password", adminController.postForgotPassword);

router.get("/verify-code", adminController.verifyCode);
router.get("/verify-code/status", adminController.getVerifyCodeState);
router.post("/verify-code", adminController.postVerifyCode);
router.post("/verify-code/resend", adminController.postResendCode);

router.get("/change-password", adminController.requireResetAuthorization, adminController.changePassword);
router.post("/change-password", adminController.postResetPassword);

router.post("/logout", requireAdmin, adminController.logout);
router.post("/profile/password", requireAdmin, adminController.postProfilePassword);

router.get("/overview", requireAdmin, adminController.dashboard);
router.get("/dashboard", requireAdmin, adminController.dashboard);
router.get("/profile", requireAdmin, adminController.profile);

router.get("/quizzes", requireAdmin, adminController.quizzes);
router.get("/quizzes/new", requireAdmin, adminController.quizForm);
router.get("/quizzes/:id/edit", requireAdmin, adminController.quizForm);
router.get("/quizzes/:id", requireAdmin, adminController.quizDetail);

router.get("/contests", requireAdmin, adminController.competitions);
router.get("/competitions", requireAdmin, adminController.competitions);
router.get("/competitions/new", requireAdmin, adminController.competitionForm);
router.get("/competitions/:id/edit", requireAdmin, adminController.competitionForm);
router.get("/competitions/:id", requireAdmin, adminController.competitionDetail);

router.get("/certificates", requireAdmin, adminController.certificates);
router.get("/feedback", requireAdmin, adminController.feedback);
router.get("/sales", requireAdmin, adminController.sales);

export default router;
