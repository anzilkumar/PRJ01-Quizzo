import { Router } from "express";

import * as categoryController from "../controllers/categoryController.js";
import adminController from "../controllers/adminController.js";
import requireAdmin, { redirectAuthenticatedAdmin } from "../middlewares/requireAdmin.js";

const router = Router();

router.get("/", redirectAuthenticatedAdmin, adminController.login);
router.post("/", adminController.postLogin);
// router.post("/login", adminController.postLogin);
router.get("/forgot-password", adminController.forgotPassword);
router.post("/forgot-password", adminController.postForgotPassword);
router.get("/verify-code", adminController.verifyCode);
router.get("/verify-code/status", adminController.getVerifyCodeState);
router.post("/verify-code", adminController.postVerifyCode);
router.post("/verify-code/resend", adminController.postResendCode);
router.get("/change-password", adminController.requireResetAuthorization, adminController.changePassword);
router.post("/change-password", adminController.postResetPassword);
router.use(requireAdmin);
router.post("/logout", adminController.logout);
router.post("/profile/password", adminController.postProfilePassword);
router.get("/overview", adminController.dashboard);
router.get("/dashboard", adminController.dashboard);
router.get("/profile", adminController.profile);

router.get("/quizzes", adminController.quizzes);
router.get("/quizzes/new", adminController.quizForm);
router.get("/quizzes/:id/edit", adminController.quizForm);
router.get("/quizzes/:id", adminController.quizDetail);
router.get("/users", adminController.users);
router.get("/users/:id", adminController.userDetail);
router.get("/contests", adminController.competitions);
router.get("/competitions", adminController.competitions);
router.get("/competitions/new", adminController.competitionForm);
router.get("/competitions/:id/edit", adminController.competitionForm);
router.get("/competitions/:id", adminController.competitionDetail);
router.get("/categories", categoryController.categoryPage);
router.get("/categories/data", categoryController.listCategories);
router.get("/categories/:id", categoryController.getCategory);
router.post("/categories", categoryController.createCategory);
router.patch("/categories/:id", categoryController.updateCategory);
router.delete("/categories/:id", categoryController.deleteCategory);
router.get("/certificates", adminController.certificates);
router.get("/feedback", adminController.feedback);
router.get("/sales", adminController.sales);

export default router;
