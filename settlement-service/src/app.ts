import express from 'express';
import routes from './routes';
import { requestIdMiddleware } from './middlewares/requestId.middleware';
import { loggerMiddleware } from './middlewares/logger.middleware';
import { errorHandlerMiddleware } from './middlewares/errorHandler.middleware';

const app = express();

app.use(express.json());
app.use(requestIdMiddleware);
app.use(loggerMiddleware);

app.use(routes);

app.use(errorHandlerMiddleware);

export default app;
