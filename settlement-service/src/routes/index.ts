import { Router } from 'express';
import eventsRoutes from './events.routes';
import settlementsRoutes from './settlements.routes';

const router = Router();

router.use('/events', eventsRoutes);
router.use('/settlements', settlementsRoutes);

export default router;
