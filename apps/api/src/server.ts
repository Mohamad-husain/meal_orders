import mongoose from 'mongoose';
import { app } from './app.js';
import { ENV } from './config/env.js';
import { Customer } from './models/Customer.js';
import { logSafeError } from './utils/safeLogger.js';

async function bootstrap() {
  try {
    console.log('Connecting to MongoDB...');
    await mongoose.connect(ENV.MONGODB_URI);
    await Customer.createIndexes();
    console.log('MongoDB connected successfully.');

    app.listen(ENV.PORT, '0.0.0.0', () => {
      console.log(`API server listening on port ${ENV.PORT}.`);
    });
  } catch (err) {
    logSafeError('Failed to start server. Check MongoDB connectivity and server configuration', err);
    process.exit(1);
  }
}

bootstrap();
