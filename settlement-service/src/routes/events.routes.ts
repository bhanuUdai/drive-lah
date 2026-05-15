import { Router } from 'express';
import { eventsController } from '../controllers/events.controller';

const router = Router();

router.post('/booking-completed', eventsController.processBookingCompleted);

export default router;
