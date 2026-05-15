import { Router } from 'express';
import { settlementsController } from '../controllers/settlements.controller';

const router = Router();

router.get('/:bookingId', settlementsController.getSettlement);

export default router;
