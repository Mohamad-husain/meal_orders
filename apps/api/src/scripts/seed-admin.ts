import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { Admin } from '../models/Admin.js';
import { ENV } from '../config/env.js';
import { logSafeError } from '../utils/safeLogger.js';

function parseArgs(): { email?: string; password?: string } {
  const args = process.argv.slice(2);
  const result: { email?: string; password?: string } = {};

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--email' || args[i] === '-e') && args[i + 1]) {
      result.email = args[i + 1];
      i++;
    } else if ((args[i] === '--password' || args[i] === '-p') && args[i + 1]) {
      result.password = args[i + 1];
      i++;
    }
  }

  return result;
}

async function seedAdmin() {
  const parsed = parseArgs();
  const email = (parsed.email || process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = (parsed.password || process.env.ADMIN_PASSWORD || '').trim();

  if (!email || !password) {
    console.error('ERROR: You must provide an email and password to create the initial admin.');
    console.error('Usage: npm run seed:admin -- --email <email> --password <password>');
    console.error('Or set ADMIN_EMAIL and ADMIN_PASSWORD environment variables.');
    process.exit(1);
  }

  if (password.length < 6) {
    console.error('ERROR: Password must be at least 6 characters long.');
    process.exit(1);
  }

  try {
    await mongoose.connect(ENV.MONGODB_URI);
    console.log('Connected to MongoDB.');

    const existing = await Admin.findOne({ email });
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    if (existing) {
      existing.passwordHash = passwordHash;
      await existing.save();
      console.log(`Admin account [${email}] updated successfully.`);
    } else {
      await Admin.create({
        email,
        passwordHash
      });
      console.log(`Admin account [${email}] created successfully.`);
    }

    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    logSafeError('Failed to seed admin', err);
    process.exit(1);
  }
}

seedAdmin();
