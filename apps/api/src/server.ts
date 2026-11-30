import mongoose from 'mongoose';
import { app } from './app.js';
import { ENV } from './config/env.js';

async function bootstrap() {
  try {
    console.log(`Connecting to MongoDB at ${ENV.MONGODB_URI}...`);
    await mongoose.connect(ENV.MONGODB_URI);
    console.log('MongoDB connected successfully.');

    app.listen(ENV.PORT, '0.0.0.0', () => {
      console.log(`API server running on http://localhost:${ENV.PORT}`);
      console.log(`Base URL for images: ${ENV.BASE_URL}`);
      console.log(`Currency: ${ENV.CURRENCY}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

bootstrap();
