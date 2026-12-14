import 'dotenv/config';
import { PrismaClient } from '../src/generated/prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';

// One-off: replaces the "pending authoring" placeholder on Tile Setter lesson AF1-6MT12.
// Usage: npx tsx scripts/author-lesson-markets-that-use-tile.ts
const LESSON_ID = 'cmxg40ljj001d407kkcauaj14';

const blocks: { type: 'IMAGE' | 'TEXT' | 'HEADER_2' | 'BULLET_LIST' | 'NUMBERED_LIST'; content: string; items?: string[]; url?: string }[] = [
  { type: 'HEADER_2', content: 'Where tile setters work' },
  { type: 'IMAGE', content: 'The main markets where tile setters work.', url: '/images/lessons/markets-that-use-tile.jpg' },
  { type: 'TEXT', content: 'Tile is installed in almost every kind of building. Knowing the main markets helps you understand what kind of work to expect, what standards apply, and where you can build a career.' },
  { type: 'TEXT', content: 'Remember: The market decides the job. A bathroom in a home and a commercial kitchen floor both use tile, but the materials, tools and standards are very different.' },
  { type: 'HEADER_2', content: 'The main markets' },
  { type: 'BULLET_LIST', content: '', items: [
    'Residential — kitchens, bathrooms, entryways, backsplashes, fireplaces and floors in homes and apartments.',
    'Commercial — offices, retail stores, restaurants, hotels and lobbies, where appearance and durability both matter.',
    'Institutional — schools, hospitals and government buildings, which need surfaces that are hard-wearing and easy to clean.',
    'Industrial — factories, food processing and laboratories, which can require floors resistant to chemicals, heat and heavy loads.',
    'Outdoor and specialty — patios, pools, fountains and exteriors, where weather and water exposure shape the installation.',
  ] },
  { type: 'HEADER_2', content: 'What changes from market to market' },
  { type: 'IMAGE', content: 'Setting porcelain tile into notched-trowel thinset — the same core skill is used in every market.', url: '/images/learner/tile-installation.jpg' },
  { type: 'NUMBERED_LIST', content: '', items: [
    'Materials — ceramic, porcelain, natural stone, glass and mosaic each suit different settings.',
    'Surface preparation — a different substrate means different underlayment, waterproofing and adhesive.',
    'Standards and safety — slip resistance, load rating and moisture exposure vary with the space.',
    'Scale and schedule — a large commercial project is planned and crewed differently from a single home.',
  ] },
  { type: 'HEADER_2', content: 'Hands-on practice' },
  { type: 'TEXT', content: 'In your in-person session, your instructor will show you samples from different markets and talk through how the installation would differ for each. Your instructor records this practice afterwards, so there is nothing to log here.' },
  { type: 'HEADER_2', content: 'What to do next' },
  { type: 'TEXT', content: 'When you have finished reading, mark this lesson complete and continue to "Related Products and Industries".' },
];

async function main() {
  const prisma = new PrismaClient({
    adapter: new PrismaPg(new Pool({ connectionString: process.env.DIRECT_URL ?? process.env.DATABASE_URL })),
  });
  const lesson = await prisma.lesson.findUnique({ where: { id: LESSON_ID } });
  if (lesson?.code !== 'AF1-6MT12') throw new Error(`Unexpected lesson: ${lesson?.code}`);
  await prisma.$transaction([
    prisma.contentBlock.deleteMany({ where: { lessonId: LESSON_ID } }),
    prisma.contentBlock.createMany({
      data: blocks.map((b, order) => ({ lessonId: LESSON_ID, type: b.type, content: b.content, items: b.items ?? [], url: b.url, order })),
    }),
  ]);
  console.log(`Wrote ${blocks.length} blocks to ${lesson.title}`);
  await prisma.$disconnect();
}
main();
