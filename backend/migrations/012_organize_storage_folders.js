/**
 * Move misc/ objects into dedicated media folders.
 *
 * Why:
 *   Several upload types (quiz questions, Connect page images, Connect
 *   content, song artwork, SuperAdmin avatars, brand campaigns) had no
 *   buildMediaKey case, so they landed in misc/. A later prefix migration
 *   could not tell those families apart.
 *
 * What:
 *   Copies each known misc/ key to its own folder, updates the DB pointer,
 *   then deletes the old object. Safe to re-run: keys already outside misc/
 *   are left alone.
 */

const {
  copyObject,
  deleteObject,
  objectExists,
} = require('../src/services/storage');

const isStorageKey = (value) =>
  typeof value === 'string' &&
  value.trim() &&
  !/^https?:\/\//i.test(value.trim());

const basenameOf = (key) => String(key).split('/').pop();

async function relocateKey(oldKey, nextKey, stats) {
  if (!isStorageKey(oldKey) || !oldKey.startsWith('misc/')) {
    return oldKey;
  }
  if (!nextKey || nextKey === oldKey) return oldKey;

  const sourceExists = await objectExists(oldKey);
  const destExists = await objectExists(nextKey);

  if (!sourceExists && destExists) {
    stats.alreadyMoved += 1;
    return nextKey;
  }
  if (!sourceExists) {
    stats.missingSource += 1;
    return oldKey;
  }

  if (!destExists) {
    await copyObject(oldKey, nextKey);
  }
  const copied = await objectExists(nextKey);
  if (!copied) {
    stats.failed += 1;
    return oldKey;
  }

  await deleteObject(oldKey);
  stats.moved += 1;
  return nextKey;
}

async function relocateQuizQuestions(db, stats) {
  const questions = db.collection('communityeventquizquestions');
  const cursor = questions.find({ imageUrl: { $regex: '^misc/' } });
  for await (const question of cursor) {
    const eventId = String(question.eventId || 'unknown');
    const userId = String(question.createdBy || 'unknown');
    const nextKey = `quizzes/${eventId}/${userId}/${basenameOf(question.imageUrl)}`;
    const stored = await relocateKey(question.imageUrl, nextKey, stats);
    if (stored !== question.imageUrl) {
      await questions.updateOne({ _id: question._id }, { $set: { imageUrl: stored } });
    }
  }
}

async function relocateConnectPages(db, stats) {
  const pages = db.collection('connectpages');
  const cursor = pages.find({
    $or: [
      { profileImage: { $regex: '^misc/' } },
      { bannerImage: { $regex: '^misc/' } },
      { 'buyItems.imageUrl': { $regex: '^misc/' } },
      { 'websiteContent.content': { $regex: '^misc/' } },
      { 'subscriptionContent.content': { $regex: '^misc/' } },
    ],
  });

  for await (const page of cursor) {
    const userId = String(page.userId || 'unknown');
    const updates = {};

    if (typeof page.profileImage === 'string' && page.profileImage.startsWith('misc/')) {
      updates.profileImage = await relocateKey(
        page.profileImage,
        `connect/${userId}/${basenameOf(page.profileImage)}`,
        stats
      );
    }
    if (typeof page.bannerImage === 'string' && page.bannerImage.startsWith('misc/')) {
      updates.bannerImage = await relocateKey(
        page.bannerImage,
        `connect/${userId}/${basenameOf(page.bannerImage)}`,
        stats
      );
    }

    if (Array.isArray(page.buyItems)) {
      const buyItems = [];
      let buyChanged = false;
      for (const item of page.buyItems) {
        if (item && typeof item.imageUrl === 'string' && item.imageUrl.startsWith('misc/')) {
          const imageUrl = await relocateKey(
            item.imageUrl,
            `connect/${userId}/${basenameOf(item.imageUrl)}`,
            stats
          );
          buyItems.push({ ...item, imageUrl });
          buyChanged = buyChanged || imageUrl !== item.imageUrl;
        } else {
          buyItems.push(item);
        }
      }
      if (buyChanged) updates.buyItems = buyItems;
    }

    const relocateBlocks = async (blocks) => {
      if (!Array.isArray(blocks)) return { blocks, changed: false };
      let changed = false;
      const next = [];
      for (const block of blocks) {
        if (
          block &&
          (block.type === 'image' || block.type === 'video') &&
          typeof block.content === 'string' &&
          block.content.startsWith('misc/')
        ) {
          const content = await relocateKey(
            block.content,
            `connect_content/${userId}/${basenameOf(block.content)}`,
            stats
          );
          next.push({ ...block, content });
          changed = changed || content !== block.content;
        } else {
          next.push(block);
        }
      }
      return { blocks: next, changed };
    };

    const website = await relocateBlocks(page.websiteContent);
    if (website.changed) updates.websiteContent = website.blocks;
    const subscription = await relocateBlocks(page.subscriptionContent);
    if (subscription.changed) updates.subscriptionContent = subscription.blocks;

    if (Object.keys(updates).length) {
      await pages.updateOne({ _id: page._id }, { $set: updates });
    }
  }
}

async function relocateSongs(db, stats) {
  const songs = db.collection('songs');
  const cursor = songs.find({ imageStorageKey: { $regex: '^misc/' } });
  for await (const song of cursor) {
    const nextKey = `song_images/${basenameOf(song.imageStorageKey)}`;
    const stored = await relocateKey(song.imageStorageKey, nextKey, stats);
    if (stored !== song.imageStorageKey) {
      await songs.updateOne({ _id: song._id }, { $set: { imageStorageKey: stored } });
    }
  }
}

async function relocateSuperAdmins(db, stats) {
  const admins = db.collection('superadmins');
  const cursor = admins.find({ avatarStorageKey: { $regex: '^misc/' } });
  for await (const admin of cursor) {
    const nextKey = `superadmin/${String(admin._id)}/${basenameOf(admin.avatarStorageKey)}`;
    const stored = await relocateKey(admin.avatarStorageKey, nextKey, stats);
    if (stored !== admin.avatarStorageKey) {
      await admins.updateOne({ _id: admin._id }, { $set: { avatarStorageKey: stored } });
    }
  }
}

async function relocateBrandCampaigns(db, stats) {
  const campaigns = db.collection('brandcampaigns');
  const cursor = campaigns.find({
    $or: [
      { heroImageKey: { $regex: '^misc/' } },
      { avatarImageKey: { $regex: '^misc/' } },
    ],
  });
  for await (const campaign of cursor) {
    const owner = String(campaign.createdBy || campaign._id);
    const updates = {};
    if (typeof campaign.heroImageKey === 'string' && campaign.heroImageKey.startsWith('misc/')) {
      updates.heroImageKey = await relocateKey(
        campaign.heroImageKey,
        `brand_campaigns/${owner}/${basenameOf(campaign.heroImageKey)}`,
        stats
      );
    }
    if (typeof campaign.avatarImageKey === 'string' && campaign.avatarImageKey.startsWith('misc/')) {
      updates.avatarImageKey = await relocateKey(
        campaign.avatarImageKey,
        `brand_campaigns/${owner}/${basenameOf(campaign.avatarImageKey)}`,
        stats
      );
    }
    if (Object.keys(updates).length) {
      await campaigns.updateOne({ _id: campaign._id }, { $set: updates });
    }
  }
}

module.exports = {
  async up(db) {
    const stats = { moved: 0, alreadyMoved: 0, missingSource: 0, failed: 0 };
    await relocateQuizQuestions(db, stats);
    await relocateConnectPages(db, stats);
    await relocateSongs(db, stats);
    await relocateSuperAdmins(db, stats);
    await relocateBrandCampaigns(db, stats);
    // eslint-disable-next-line no-console
    console.log(
      `[012_organize_storage_folders] moved=${stats.moved} alreadyMoved=${stats.alreadyMoved} missingSource=${stats.missingSource} failed=${stats.failed}`
    );
  },

  async down() {
    // Objects stay in the dedicated folders. Reversing would mix them back into misc/.
  },
};
