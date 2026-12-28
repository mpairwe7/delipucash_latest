import dotenv from 'dotenv';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, '..');

function loadEnv() {
  if (process.env.DOTENV_CONFIG_PATH) {
    const abs = path.isAbsolute(process.env.DOTENV_CONFIG_PATH)
      ? process.env.DOTENV_CONFIG_PATH
      : path.join(serverRoot, process.env.DOTENV_CONFIG_PATH);
    if (existsSync(abs)) {
      dotenv.config({ path: abs, override: false });
    }
    return;
  }

  for (const rel of ['.env.production.local', '.env.local', '.env']) {
    const abs = path.join(serverRoot, rel);
    if (existsSync(abs)) {
      dotenv.config({ path: abs, override: false });
    }
  }
}

loadEnv();

const DRY_RUN = process.argv.includes('--dry-run');
const TARGET_FOLLOWER_EMAIL = process.env.SEED_FOLLOWER_EMAIL || '';
const DEAD_VIDEO_MARKERS = [
  'commondatastorage.googleapis.com/gtv-videos-bucket',
  'storage.googleapis.com/gtv-videos-bucket',
];

const hoursAgo = (h) => new Date(Date.now() - h * 3600_000);

const CREATOR_PROFILES = [
  {
    key: 'farm',
    firstName: 'Nimukama',
    lastName: 'Mixed Farm',
    email: 'farm@nimukamafarm.ug',
    phone: '+256700200001',
  },
  {
    key: 'k9',
    firstName: 'NMF Kennels',
    lastName: 'K9',
    email: 'k9@nimukamafarm.ug',
    phone: '+256700200002',
  },
  {
    key: 'knpv',
    firstName: 'NMF KNPV',
    lastName: 'Trials',
    email: 'knpv@nimukamafarm.ug',
    phone: '+256700200003',
  },
  {
    key: 'dogtv',
    firstName: 'DogTv',
    lastName: 'Uganda',
    email: 'kennels@dogtvuganda.ug',
    phone: '+256700200004',
  },
];

export const YOUTUBE_SEED_VIDEOS = [
  {
    youtubeId: 'XJwn-VYxWek',
    creatorKey: 'knpv',
    title: 'Delta Stops a Fleeing Aggressor on a Bicycle — NMF Kennels',
    description:
      'Short KNPV protection drill from NMF Kennels Uganda showing Delta intercepting and holding a fleeing decoy on a bicycle.',
    videoUrl: 'https://www.youtube.com/watch?v=XJwn-VYxWek',
    duration: 42,
    topicTags: ['nimukama', 'kennel', 'nmf', 'knpv', 'k9', 'uganda', 'dogs', 'protection'],
    views: 1420,
    likes: 118,
    sharesCount: 24,
    completionsCount: 890,
    hoursOld: 2,
  },
  {
    youtubeId: 'mueXKoRQszE',
    creatorKey: 'knpv',
    title: 'Delta Protection Hold Drill on Moving Bicycle',
    description:
      'Control and bite-hold execution during a high-speed bicycle pursuit drill at Nimukama Mixed Farm & NMF Kennels.',
    videoUrl: 'https://www.youtube.com/watch?v=mueXKoRQszE',
    duration: 51,
    topicTags: ['nimukama', 'kennel', 'nmf', 'knpv', 'k9', 'uganda', 'dogs', 'farm'],
    views: 980,
    likes: 86,
    sharesCount: 19,
    completionsCount: 640,
    hoursOld: 8,
  },
  {
    youtubeId: '9N1fetvMKDM',
    creatorKey: 'knpv',
    title: 'Maxy KNPV Ph1 Bicycle Attack Training',
    description:
      'Maxy preparing for KNPV Ph1 trials with precision bicycle interception training at NMF Kennels in Kyankwanzi, Uganda.',
    videoUrl: 'https://www.youtube.com/watch?v=9N1fetvMKDM',
    duration: 52,
    topicTags: ['nimukama', 'kennel', 'nmf', 'knpv', 'k9', 'uganda', 'dogs', 'training'],
    views: 1650,
    likes: 142,
    sharesCount: 31,
    completionsCount: 1020,
    hoursOld: 14,
  },
  {
    youtubeId: 'SDyGM7eMAEg',
    creatorKey: 'k9',
    title: 'Bruno Showcasing Protection Dog Training at NMF Kennels Uganda',
    description:
      'Bruno demonstrates calm obedience, handler focus, and decisive protection work at NMF Kennels Uganda.',
    videoUrl: 'https://www.youtube.com/watch?v=SDyGM7eMAEg',
    duration: 64,
    topicTags: ['nimukama', 'kennel', 'nmf', 'k9', 'uganda', 'dogs', 'protection', 'farm'],
    views: 2840,
    likes: 235,
    sharesCount: 48,
    completionsCount: 1790,
    hoursOld: 20,
  },
  {
    youtubeId: 'RrNUBgK3j6I',
    creatorKey: 'k9',
    title: 'Maxy Bite Work Training & Clean OUT Commands',
    description:
      'Handler-led bite work coupled with reliable OUT releases showing disciplined working-dog control at NMF Kennels.',
    videoUrl: 'https://www.youtube.com/watch?v=RrNUBgK3j6I',
    duration: 75,
    topicTags: ['nimukama', 'kennel', 'nmf', 'k9', 'obedience', 'uganda', 'dogs'],
    views: 740,
    likes: 64,
    sharesCount: 12,
    completionsCount: 455,
    hoursOld: 28,
  },
  {
    youtubeId: 'cdQv6aW1pck',
    creatorKey: 'k9',
    title: 'Maxy of NMF Kennels — KNPV Leg Bite Training',
    description:
      'Targeted KNPV leg bite conditioning session demonstrating drive, grip stability, and control under pressure.',
    videoUrl: 'https://www.youtube.com/watch?v=cdQv6aW1pck',
    duration: 95,
    topicTags: ['nimukama', 'kennel', 'nmf', 'knpv', 'k9', 'uganda', 'dogs'],
    views: 2110,
    likes: 174,
    sharesCount: 29,
    completionsCount: 1220,
    hoursOld: 36,
  },
  {
    youtubeId: 'xmfNI649wEQ',
    creatorKey: 'farm',
    title: 'Bruno Guards Against Pickpocket on Handler Command',
    description:
      'Real-world personal security scenario from Nimukama Mixed Farm & NMF Kennels: Bruno responds instantly to a pickpocket threat.',
    videoUrl: 'https://www.youtube.com/watch?v=xmfNI649wEQ',
    duration: 99,
    topicTags: ['nimukama', 'farm', 'kennel', 'nmf', 'k9', 'uganda', 'security', 'dogs'],
    views: 3490,
    likes: 298,
    sharesCount: 64,
    completionsCount: 2150,
    hoursOld: 44,
  },
  {
    youtubeId: 'IShHnMoq420',
    creatorKey: 'farm',
    title: 'Irwin Unearths Hidden Explosives Material — NMF K9',
    description:
      'Search and detection demonstration at Nimukama Mixed Farm featuring K9 Irwin locating concealed scent material.',
    videoUrl: 'https://www.youtube.com/watch?v=IShHnMoq420',
    duration: 140,
    topicTags: ['nimukama', 'farm', 'kennel', 'nmf', 'k9', 'detection', 'uganda', 'dogs'],
    views: 2630,
    likes: 204,
    sharesCount: 39,
    completionsCount: 1510,
    hoursOld: 52,
  },
  {
    youtubeId: 'v0eVk90kwWg',
    creatorKey: 'dogtv',
    title: 'Uganda DogWalk & DogFestival Community Highlights',
    description:
      'Short highlight clip of dog lovers and breeders coming together at the Uganda DogWalk & DogFestival.',
    videoUrl: 'https://www.youtube.com/shorts/v0eVk90kwWg',
    duration: 29,
    topicTags: ['kennel', 'uganda', 'dogs', 'dogfestival', 'community', 'shorts'],
    views: 4820,
    likes: 412,
    sharesCount: 91,
    completionsCount: 3490,
    hoursOld: 62,
  },
  {
    youtubeId: 'tpOqkE5lQ3s',
    creatorKey: 'dogtv',
    title: 'Caucasian Shepherd Guard Dog Showcase in Uganda',
    description:
      'Short spotlight on a Caucasian Shepherd livestock and homestead guardian breed in Uganda.',
    videoUrl: 'https://www.youtube.com/shorts/tpOqkE5lQ3s',
    duration: 28,
    topicTags: ['kennel', 'farm', 'uganda', 'dogs', 'caucasian-shepherd', 'guard', 'shorts'],
    views: 3180,
    likes: 267,
    sharesCount: 53,
    completionsCount: 2280,
    hoursOld: 72,
  },
];

const isDeadSampleUrl = (url) =>
  typeof url === 'string' && DEAD_VIDEO_MARKERS.some((marker) => url.includes(marker));

async function main() {
  const connectionString = process.env.DIRECT_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    console.error('ERROR: DATABASE_URL or DIRECT_DATABASE_URL is required.');
    process.exit(1);
  }

  const pool = new pg.Pool({ connectionString, max: 3 });
  const adapter = new PrismaPg(pool);
  const prisma = new PrismaClient({ adapter });

  try {
    console.log(`Mode: ${DRY_RUN ? 'DRY RUN' : 'LIVE'}`);

    const allVideos = await prisma.video.findMany({
      select: { id: true, title: true, videoUrl: true, r2VideoKey: true, storageProvider: true },
    });

    const deadVideos = allVideos.filter(
      (v) => !v.r2VideoKey && isDeadSampleUrl(v.videoUrl),
    );
    const preservedVideos = allVideos.filter((v) => !deadVideos.some((d) => d.id === v.id));

    console.log(`Videos found: ${allVideos.length}`);
    console.log(`Dead sample videos to delete: ${deadVideos.length}`);
    for (const v of deadVideos) {
      console.log(`  - DELETE ${v.id} | ${v.title}`);
    }
    console.log(`Videos preserved: ${preservedVideos.length}`);
    for (const v of preservedVideos) {
      console.log(`  + KEEP ${v.id} | ${v.title} | storage=${v.storageProvider || 'unknown'} | r2Key=${v.r2VideoKey ? 'yes' : 'no'}`);
    }

    const adsWithVideo = await prisma.ad.findMany({
      where: { videoUrl: { not: null } },
      select: { id: true, title: true, videoUrl: true },
    });
    const deadVideoAds = adsWithVideo.filter((a) => isDeadSampleUrl(a.videoUrl));
    console.log(`Ads with dead videoUrl to clear: ${deadVideoAds.length}`);
    for (const a of deadVideoAds) {
      console.log(`  - CLEAR AD ${a.id} | ${a.title}`);
    }

    const targetFollower = TARGET_FOLLOWER_EMAIL
      ? await prisma.appUser.findFirst({
          where: { email: TARGET_FOLLOWER_EMAIL },
          select: { id: true, email: true },
        })
      : null;
    console.log(`Target follower account: ${targetFollower ? targetFollower.email : 'not set/found (skipping follows)'}`);

    if (DRY_RUN) {
      console.log(`Would upsert ${CREATOR_PROFILES.length} creators and ${YOUTUBE_SEED_VIDEOS.length} YouTube videos.`);
      return;
    }

    if (deadVideos.length > 0) {
      const deadIds = deadVideos.map((v) => v.id);
      await prisma.$transaction([
        prisma.comment.deleteMany({ where: { videoId: { in: deadIds } } }),
        prisma.video.deleteMany({ where: { id: { in: deadIds } } }),
      ]);
      console.log(`Deleted ${deadVideos.length} dead sample videos.`);
    }

    if (deadVideoAds.length > 0) {
      await prisma.ad.updateMany({
        where: { id: { in: deadVideoAds.map((a) => a.id) } },
        data: { videoUrl: null },
      });
      console.log(`Cleared dead videoUrl on ${deadVideoAds.length} ad(s).`);
    }

    const creatorByKey = new Map();
    for (const profile of CREATOR_PROFILES) {
      let user = await prisma.appUser.findFirst({
        where: { email: profile.email },
        select: { id: true, email: true, firstName: true, lastName: true },
      });
      if (!user) {
        user = await prisma.appUser.create({
          data: {
            email: profile.email,
            firstName: profile.firstName,
            lastName: profile.lastName,
            phone: profile.phone,
            password: '$2b$10$placeholder_hash_not_for_login',
            role: 'USER',
            followersCount: 0,
            followingCount: 0,
          },
          select: { id: true, email: true, firstName: true, lastName: true },
        });
        console.log(`Created creator: ${user.firstName} ${user.lastName} (${user.email})`);
      } else {
        console.log(`Reusing creator: ${user.firstName} ${user.lastName} (${user.email})`);
      }
      creatorByKey.set(profile.key, user);
    }

    let createdCount = 0;
    let updatedCount = 0;
    for (const item of YOUTUBE_SEED_VIDEOS) {
      const creator = creatorByKey.get(item.creatorKey);
      const thumbnail = `https://i.ytimg.com/vi/${item.youtubeId}/hqdefault.jpg`;
      const existing = await prisma.video.findFirst({
        where: {
          videoUrl: item.videoUrl,
          userId: creator.id,
          storageProvider: 'youtube',
          r2VideoKey: null,
        },
        select: { id: true },
      });

      const metadata = {
        title: item.title,
        description: item.description,
        thumbnail,
        duration: item.duration,
        topicTags: item.topicTags,
        country: 'UG',
        language: 'en',
        isProcessed: true,
        processingStatus: 'completed',
      };

      if (existing) {
        await prisma.video.update({ where: { id: existing.id }, data: metadata });
        updatedCount += 1;
      } else {
        await prisma.video.create({
          data: {
            ...metadata,
            videoUrl: item.videoUrl,
            userId: creator.id,
            views: item.views,
            likes: item.likes,
            sharesCount: item.sharesCount,
            completionsCount: item.completionsCount,
            commentsCount: 0,
            storageProvider: 'youtube',
            r2VideoKey: null,
            r2ThumbnailKey: null,
            createdAt: hoursAgo(item.hoursOld),
          },
        });
        createdCount += 1;
      }
    }
    console.log(`YouTube videos upserted: ${createdCount} created, ${updatedCount} updated.`);

    if (targetFollower) {
      let followsCreated = 0;
      for (const key of ['farm', 'k9', 'knpv', 'dogtv']) {
        const creator = creatorByKey.get(key);
        if (!creator || creator.id === targetFollower.id) continue;
        const existingFollow = await prisma.creatorFollow.findUnique({
          where: {
            followerId_followingId: {
              followerId: targetFollower.id,
              followingId: creator.id,
            },
          },
          select: { id: true },
        });
        if (existingFollow) continue;
        await prisma.$transaction([
          prisma.creatorFollow.create({
            data: {
              followerId: targetFollower.id,
              followingId: creator.id,
            },
          }),
          prisma.appUser.update({
            where: { id: creator.id },
            data: { followersCount: { increment: 1 } },
          }),
          prisma.appUser.update({
            where: { id: targetFollower.id },
            data: { followingCount: { increment: 1 } },
          }),
        ]);
        followsCreated += 1;
      }
      console.log(`CreatorFollow links created for ${targetFollower.email}: ${followsCreated}`);
    }
  } finally {
    await prisma.$disconnect();
    await pool.end().catch(() => {});
  }
}

main().catch((err) => {
  console.error('Reseed failed:', err.message);
  process.exit(1);
});
