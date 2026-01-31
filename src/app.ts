import express from 'express';
import cors from 'cors';
import { router } from './routes';

export const app = express();

app.use(cors());
app.use(express.json());

// Health Check
app.get('/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Mount Routes
app.use('/api', router);

// Error Handler
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error('🔥 API Error:', err);
    res.status(500).json({ error: err.message || 'Internal Server Error' });
});
