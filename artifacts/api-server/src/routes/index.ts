import { Router, type IRouter } from "express";
import healthRouter from "./health";
import storageRouter from "./storage";
import organizationsRouter from "./organizations";
import templatesRouter from "./templates";
import certificatesRouter from "./certificates";
import verificationRouter from "./verification";
import analyticsRouter from "./analytics";

const router: IRouter = Router();

router.use(healthRouter);
router.use(storageRouter);
router.use(organizationsRouter);
router.use(templatesRouter);
router.use(certificatesRouter);
router.use(verificationRouter);
router.use(analyticsRouter);

export default router;
