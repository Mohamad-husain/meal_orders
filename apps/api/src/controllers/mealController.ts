import { Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { Meal } from '../models/Meal.js';
import { ENV } from '../config/env.js';
import {
  LEGACY_DEFAULT_CURRENCY,
  resolveCurrencyCode,
  toMajorUnits,
  toMinorUnits
} from '../utils/currency.js';

export function formatImageUrl(imagePath: string, req?: Request): string {
  if (!imagePath) return '';
  if (imagePath.startsWith('http://') || imagePath.startsWith('https://')) {
    return imagePath;
  }
  
  // Keep local development image URLs reachable from a phone on the same network.
  const host = req?.get('host');
  const protocol = req?.protocol || 'http';
  const configuredBase = ENV.BASE_URL.replace(/\/+$/, '');
  const isLocalBase = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configuredBase);
  const base = isLocalBase && host ? `${protocol}://${host}` : configuredBase;
  const cleanPath = imagePath.startsWith('/') ? imagePath : `/${imagePath}`;
  return `${base}/${cleanPath.replace(/^\/+/, '')}`;
}

export async function getPublicMeals(req: Request, res: Response): Promise<void> {
  const meals = await Meal.find({ isAvailable: true, currency: ENV.CURRENCY })
    .sort({ createdAt: -1 })
    .lean();
  const formatted = meals.map((doc) => ({
    ...doc,
    currency: resolveCurrencyCode(doc.currency, ENV.CURRENCY),
    imageUrl: formatImageUrl(doc.image, req)
  }));
  res.json({
    success: true,
    currency: ENV.CURRENCY,
    meals: formatted
  });
}

export async function getPublicMealById(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: 'Invalid meal ID format'
    });
    return;
  }

  const doc = await Meal.findOne({ _id: id, isAvailable: true, currency: ENV.CURRENCY }).lean();
  if (!doc) {
    res.status(404).json({
      success: false,
      code: 'MEAL_NOT_FOUND',
      message: 'Meal not found or currently unavailable'
    });
    return;
  }

  res.json({
    success: true,
    meal: {
      ...doc,
      currency: resolveCurrencyCode(doc.currency, ENV.CURRENCY),
      imageUrl: formatImageUrl(doc.image, req)
    }
  });
}

export async function getAdminMeals(req: Request, res: Response): Promise<void> {
  const meals = await Meal.find().sort({ createdAt: -1 }).lean();
  const formatted = meals.map((doc) => {
    const mealCurrency = resolveCurrencyCode(doc.currency, LEGACY_DEFAULT_CURRENCY);
    return {
      ...doc,
      currency: mealCurrency,
      needsCurrencyUpdate: mealCurrency !== ENV.CURRENCY,
      targetCurrency: ENV.CURRENCY,
      imageUrl: formatImageUrl(doc.image, req)
    };
  });
  res.json({
    success: true,
    currency: ENV.CURRENCY,
    meals: formatted
  });
}

export async function createAdminMeal(req: Request, res: Response): Promise<void> {
  const nameEn = req.body.nameEn || req.body['name[en]'] || req.body.name?.en;
  const nameAr = req.body.nameAr || req.body['name[ar]'] || req.body.name?.ar;
  const descEn = req.body.descEn || req.body['description[en]'] || req.body.description?.en;
  const descAr = req.body.descAr || req.body['description[ar]'] || req.body.description?.ar;
  const price = req.body.price;
  const isAvailable = req.body.isAvailable;

  if (!nameEn || typeof nameEn !== 'string' || !nameEn.trim()) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'English meal name is required'
    });
    return;
  }

  const numPrice = Number(price);
  const priceInCents = Number.isFinite(numPrice) ? toMinorUnits(numPrice, ENV.CURRENCY) : 0;
  if (!Number.isFinite(numPrice) || numPrice <= 0 || priceInCents < 1) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Price must be a valid positive amount'
    });
    return;
  }

  const normalizedPrice = toMajorUnits(priceInCents, ENV.CURRENCY);

  let imagePath = '';
  if (req.file) {
    imagePath = `/uploads/${req.file.filename}`;
  } else if (req.body.image) {
    imagePath = req.body.image;
  }

  if (!imagePath) {
    res.status(400).json({
      success: false,
      code: 'VALIDATION_ERROR',
      message: 'Meal image is required'
    });
    return;
  }

  const meal = new Meal({
    name: {
      en: nameEn.trim(),
      ar: nameAr ? nameAr.trim() : ''
    },
    description: {
      en: descEn ? descEn.trim() : '',
      ar: descAr ? descAr.trim() : ''
    },
    image: imagePath,
    price: normalizedPrice,
    priceInCents,
    currency: ENV.CURRENCY,
    isAvailable: isAvailable !== undefined ? (isAvailable === 'true' || isAvailable === true) : true
  });

  await meal.save();

  const doc = meal.toObject();
  res.status(201).json({
    success: true,
    meal: {
      ...doc,
      currency: ENV.CURRENCY,
      needsCurrencyUpdate: false,
      targetCurrency: ENV.CURRENCY,
      imageUrl: formatImageUrl(doc.image, req)
    }
  });
}

export async function updateAdminMeal(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: 'Invalid meal ID format'
    });
    return;
  }

  const rawMeal = await Meal.findById(id).lean();
  const meal = rawMeal ? await Meal.findById(id) : null;
  if (!meal || !rawMeal) {
    res.status(404).json({
      success: false,
      code: 'MEAL_NOT_FOUND',
      message: 'Meal not found'
    });
    return;
  }

  const existingCurrency = resolveCurrencyCode(rawMeal.currency, LEGACY_DEFAULT_CURRENCY);
  meal.currency = existingCurrency;

  const nameEn = req.body.nameEn ?? req.body['name[en]'] ?? req.body.name?.en;
  const nameAr = req.body.nameAr ?? req.body['name[ar]'] ?? req.body.name?.ar;
  const descEn = req.body.descEn ?? req.body['description[en]'] ?? req.body.description?.en;
  const descAr = req.body.descAr ?? req.body['description[ar]'] ?? req.body.description?.ar;
  const price = req.body.price;
  const isAvailable = req.body.isAvailable;
  const image = req.body.image;

  if (nameEn !== undefined) {
    if (!nameEn.trim()) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'English meal name cannot be empty'
      });
      return;
    }
    meal.name.en = nameEn.trim();
  }

  if (nameAr !== undefined) {
    meal.name.ar = nameAr.trim();
  }

  if (descEn !== undefined) {
    if (!meal.description) meal.description = { en: '', ar: '' };
    meal.description.en = descEn.trim();
  }

  if (descAr !== undefined) {
    if (!meal.description) meal.description = { en: '', ar: '' };
    meal.description.ar = descAr.trim();
  }

  if (price !== undefined && price !== '') {
    const numPrice = Number(price);
    const priceInCents = Number.isFinite(numPrice) ? toMinorUnits(numPrice, ENV.CURRENCY) : 0;
    if (!Number.isFinite(numPrice) || numPrice <= 0 || priceInCents < 1) {
      res.status(400).json({
        success: false,
        code: 'VALIDATION_ERROR',
        message: 'Price must be a valid positive amount'
      });
      return;
    }
    meal.currency = ENV.CURRENCY;
    meal.priceInCents = priceInCents;
    meal.price = toMajorUnits(priceInCents, ENV.CURRENCY);
  }

  if (isAvailable !== undefined) {
    meal.isAvailable = isAvailable === 'true' || isAvailable === true;
  }

  if (req.file) {
    meal.image = `/uploads/${req.file.filename}`;
  } else if (image) {
    meal.image = image;
  }

  await meal.save();

  const doc = meal.toObject();
  const finalCurrency = resolveCurrencyCode(doc.currency, LEGACY_DEFAULT_CURRENCY);
  res.json({
    success: true,
    meal: {
      ...doc,
      currency: finalCurrency,
      needsCurrencyUpdate: finalCurrency !== ENV.CURRENCY,
      targetCurrency: ENV.CURRENCY,
      imageUrl: formatImageUrl(doc.image, req)
    }
  });
}

export async function deleteAdminMeal(req: Request, res: Response): Promise<void> {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    res.status(400).json({
      success: false,
      code: 'INVALID_ID',
      message: 'Invalid meal ID format'
    });
    return;
  }

  const deletedMeal = await Meal.findByIdAndDelete(id).lean();
  if (!deletedMeal) {
    res.status(404).json({
      success: false,
      code: 'MEAL_NOT_FOUND',
      message: 'Meal not found'
    });
    return;
  }

  // Safely clean up orphaned local upload file if no remaining meal uses it
  if (typeof deletedMeal.image === 'string' && deletedMeal.image.startsWith('/uploads/')) {
    const filename = path.basename(deletedMeal.image);
    const fullPath = path.join(ENV.UPLOAD_DIR, filename);
    const otherReference = await Meal.exists({ image: deletedMeal.image });
    if (!otherReference) {
      fs.promises.unlink(fullPath).catch(() => {});
    }
  }

  res.json({
    success: true,
    message: 'Meal deleted successfully',
    deletedId: id
  });
}
