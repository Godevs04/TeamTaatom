/**
 * Backfill ConnectPage.category from legacy `connect` → `community`.
 *
 * Why:
 *   App create historically omitted `category` from FormData, so pages were
 *   stored as `connect`. The Events / CommunityHub UI only mounted for
 *   `category === 'community'`, so owners could not create events.
 *
 * What:
 *   Sets category to `community` for every non-admin page still marked
 *   `connect`. Admin/platform pages (`isAdminPage: true`) are left alone
 *   (they already unlock the hub via isAdminPage).
 *
 * Safe to re-run: idempotent.
 */

module.exports = {
  async up(db) {
    const pages = db.collection('connectpages');
    const result = await pages.updateMany(
      {
        category: 'connect',
        isAdminPage: { $ne: true },
      },
      { $set: { category: 'community' } }
    );
    // eslint-disable-next-line no-console
    console.log(
      `[011_backfill_connect_category_community] matched=${result.matchedCount} modified=${result.modifiedCount}`
    );
  },

  async down(db) {
    // Irreversible intentionally — product surface is unified communities.
    void db;
  },
};
