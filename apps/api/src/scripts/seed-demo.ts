import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { Meal } from '../models/Meal.js';
import { ENV } from '../config/env.js';
import { toMinorUnits } from '../utils/currency.js';
import { logSafeError } from '../utils/safeLogger.js';

// Minimal valid PNG buffer generator (single color or pattern 120x120)
// Using pure node buffer to ensure valid PNG magic bytes and chunk structures
function createColoredPngBuffer(r: number, g: number, b: number): Buffer {
  // A tiny valid 8x8 PNG header and compressed IDAT data
  // Even simpler: valid 1x1 PNG or 100x100 PNG
  // Here is a standard valid 10x10 PNG buffer generator with PNG signature
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  
  // IHDR: 10x10, 8-bit RGBA
  const width = 10;
  const height = 10;
  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData.writeUInt8(8, 8); // bit depth
  ihdrData.writeUInt8(6, 9); // RGBA
  ihdrData.writeUInt8(0, 10); // compression
  ihdrData.writeUInt8(0, 11); // filter
  ihdrData.writeUInt8(0, 12); // interlace

  function makeChunk(type: string, data: Buffer): Buffer {
    const len = data.length;
    const buf = Buffer.alloc(12 + len);
    buf.writeUInt32BE(len, 0);
    buf.write(type, 4, 4, 'ascii');
    data.copy(buf, 8);
    // basic CRC or standard CRC calculation
    let crc = 0xffffffff;
    const toCheck = buf.subarray(4, 8 + len);
    for (let i = 0; i < toCheck.length; i++) {
      crc ^= toCheck[i];
      for (let j = 0; j < 8; j++) {
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
    }
    buf.writeInt32BE((crc ^ 0xffffffff) | 0, 8 + len);
    return buf;
  }

  const ihdrChunk = makeChunk('IHDR', ihdrData);

  // Raw image data: height rows, each starts with filter byte 0, then width * 4 bytes RGBA
  const rawRow = Buffer.alloc(1 + width * 4);
  rawRow.writeUInt8(0, 0); // No filter
  for (let x = 0; x < width; x++) {
    rawRow.writeUInt8(r, 1 + x * 4);
    rawRow.writeUInt8(g, 1 + x * 4 + 1);
    rawRow.writeUInt8(b, 1 + x * 4 + 2);
    rawRow.writeUInt8(255, 1 + x * 4 + 3);
  }
  const rawData = Buffer.concat(Array(height).fill(rawRow));

  // ZLIB deflate for rawData: uncompressed deflate block (BTYPE=00)
  const zlibHeader = Buffer.from([0x78, 0x01]); // standard zlib header
  const blocks: Buffer[] = [zlibHeader];
  const maxBlock = 65535;
  for (let offset = 0; offset < rawData.length; offset += maxBlock) {
    const end = Math.min(offset + maxBlock, rawData.length);
    const chunk = rawData.subarray(offset, end);
    const isFinal = end === rawData.length;
    const blockHeader = Buffer.alloc(5);
    blockHeader.writeUInt8(isFinal ? 0x01 : 0x00, 0);
    blockHeader.writeUInt16LE(chunk.length, 1);
    blockHeader.writeUInt16LE(~chunk.length & 0xffff, 3);
    blocks.push(blockHeader, chunk);
  }

  // Adler32 checksum
  let a = 1;
  let bVal = 0;
  for (let i = 0; i < rawData.length; i++) {
    a = (a + rawData[i]) % 65521;
    bVal = (bVal + a) % 65521;
  }
  const adler = Buffer.alloc(4);
  adler.writeUInt32BE(((bVal << 16) | a) >>> 0, 0);
  blocks.push(adler);

  const idatChunk = makeChunk('IDAT', Buffer.concat(blocks));
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const DEMO_MEALS = [
  {
    name: {
      en: 'Classic Angus Burger',
      ar: 'برغر أنغوس كلاسيكي'
    },
    description: {
      en: 'Juicy 200g Angus beef patty with cheddar cheese, crisp lettuce, tomato, and special sauce.',
      ar: 'شريحة لحم أنغوس بقري بوزن 200 غرام مع جبنة الشيدر، الخس الطازج، الطماطم والصلصة الخاصة.'
    },
    price: 1.75,
    color: [180, 80, 50],
    filename: 'angus-burger.png'
  },
  {
    name: {
      en: 'Crispy Chicken Strips',
      ar: 'أصابع الدجاج المقرمشة'
    },
    description: {
      en: 'Golden fried chicken tenders served with seasoned honey mustard and garlic dip.',
      ar: 'قطع دجاج مقرمشة ذهبية تقدم مع صلصة الخردل بالعسل وصوص الثوم.'
    },
    price: 1.5,
    color: [220, 160, 40],
    filename: 'crispy-chicken.png'
  },
  {
    name: {
      en: 'Italian Margherita Pizza',
      ar: 'بيتزا مارغريتا إيطالية'
    },
    description: {
      en: 'Stone-baked sourdough crust with San Marzano tomatoes, fresh mozzarella, and aromatic basil.',
      ar: 'عجينة مخبوزة على الحجر مع طماطم سان مارزانو، جبنة موزاريلا طازجة وريحان عطري.'
    },
    price: 2.25,
    color: [200, 60, 40],
    filename: 'margherita-pizza.png'
  },
  {
    name: {
      en: 'Shawarma Arabi Platter',
      ar: 'وجبة شاورما عربي سوبر'
    },
    description: {
      en: 'Toasted Saj wrap sliced with garlic whip, pickles, and crispy spiced fries on the side.',
      ar: 'شاورما في خبز الصاج المحمص مقطعة مع صوص الثومية والمخلل وبطاطس مبهرة جانبية.'
    },
    price: 1.25,
    color: [190, 130, 70],
    filename: 'shawarma-arabi.png'
  },
  {
    name: {
      en: 'Mediterranean Greek Salad',
      ar: 'سلطة يونانية متوسطية'
    },
    description: {
      en: 'Fresh cucumbers, Kalamata olives, diced feta cheese, and extra virgin olive oil.',
      ar: 'خيار طازج، زيتون كالاماتا، مكعبات جبنة الفيتا، وزيت زيتون بكر ممتاز.'
    },
    price: 1.1,
    color: [60, 160, 80],
    filename: 'greek-salad.png'
  },
  {
    name: {
      en: 'Golden Seasoned Fries',
      ar: 'بطاطس مقلية ذهبية مبهرة'
    },
    description: {
      en: 'Crispy skin-on french fries seasoned with house paprika salt blend.',
      ar: 'بطاطس مقلية مقرمشة ومتبلة بخلطة البابريكا الخاصة.'
    },
    price: 0.65,
    color: [240, 200, 60],
    filename: 'seasoned-fries.png'
  }
];

async function seedDemoMeals() {
  try {
    if (!fs.existsSync(ENV.UPLOAD_DIR)) {
      fs.mkdirSync(ENV.UPLOAD_DIR, { recursive: true });
    }

    await mongoose.connect(ENV.MONGODB_URI);
    console.log('Connected to MongoDB.');

    for (const item of DEMO_MEALS) {
      const filePath = path.join(ENV.UPLOAD_DIR, item.filename);
      const pngBuffer = createColoredPngBuffer(item.color[0], item.color[1], item.color[2]);
      fs.writeFileSync(filePath, pngBuffer);

      const imageRelPath = `/uploads/${item.filename}`;
      const priceInCents = toMinorUnits(item.price, ENV.CURRENCY);

      const existing = await Meal.findOne({ 'name.en': item.name.en });
      if (existing) {
        existing.name = item.name;
        existing.description = item.description;
        existing.price = item.price;
        existing.priceInCents = priceInCents;
        existing.currency = ENV.CURRENCY;
        existing.image = imageRelPath;
        existing.isAvailable = true;
        await existing.save();
        console.log(`Updated demo meal: ${item.name.en} / ${item.name.ar}`);
      } else {
        await Meal.create({
          name: item.name,
          description: item.description,
          price: item.price,
          priceInCents,
          currency: ENV.CURRENCY,
          image: imageRelPath,
          isAvailable: true
        });
        console.log(`Created demo meal: ${item.name.en} / ${item.name.ar}`);
      }
    }

    console.log('Demo meals seeded successfully.');
    await mongoose.disconnect();
    process.exit(0);
  } catch (err) {
    logSafeError('Failed to seed demo meals', err);
    process.exit(1);
  }
}

seedDemoMeals();
