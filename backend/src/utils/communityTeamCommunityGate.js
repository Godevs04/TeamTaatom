/**
 * When a community follow request is accepted/rejected, settle any event-team
 * invites that were waiting on that approval.
 */

const CommunityEventTeam = require('../models/CommunityEventTeam');
const Notification = require('../models/Notification');
const { isTeamRosterComplete } = require('./communityLimits');

function idStr(id) {
  return id != null ? String(id._id || id) : '';
}

async function expireTeamInviteNotifications({ teamId, inviteeIds, reason = 'expired' }) {
  const ids = (inviteeIds || []).map(idStr).filter(Boolean);
  if (!ids.length || !teamId) return;
  const decision =
    reason === 'declined' ? 'rejected' : reason === 'cancelled' ? 'cancelled' : 'expired';
  await Notification.updateMany(
    {
      type: 'community_event_team_invite',
      toUser: { $in: ids },
      $or: [{ 'metadata.teamId': String(teamId) }, { 'metadata.teamId': teamId }],
      'metadata.inviteDecision': { $nin: ['accepted', 'rejected', 'cancelled', 'expired'] },
    },
    {
      $set: {
        isRead: true,
        'metadata.inviteStatus': reason === 'declined' ? 'declined' : reason,
        'metadata.inviteDecision': decision,
      },
    }
  ).catch(() => null);
}

/**
 * Move a user from pendingCommunityApprovalIds onto memberIds (follow accepted).
 */
async function settleTeamPendingCommunityApproval({ connectPageId, followerId, approved }) {
  const pageId = idStr(connectPageId);
  const uid = idStr(followerId);
  if (!pageId || !uid) return { settled: 0 };

  const teams = await CommunityEventTeam.find({
    connectPageId: pageId,
    status: { $in: ['forming', 'active'] },
    pendingCommunityApprovalIds: followerId,
  });

  let settled = 0;
  for (const team of teams) {
    const before = (team.pendingCommunityApprovalIds || []).map(idStr);
    if (!before.includes(uid)) continue;

    team.pendingCommunityApprovalIds = (team.pendingCommunityApprovalIds || []).filter(
      (id) => idStr(id) !== uid
    );

    if (approved) {
      if (!(team.memberIds || []).some((id) => idStr(id) === uid)) {
        team.memberIds.push(followerId);
      }
      team.isComplete = isTeamRosterComplete(team);
      // Stay forming until captain joins competition; only mark active after that.
      if (!team.isComplete && team.status !== 'withdrawn') {
        team.status = 'forming';
      } else if (team.isComplete && team.status !== 'withdrawn' && team.status !== 'active') {
        team.status = 'forming';
      }
    } else {
      team.isComplete = false;
      if (team.status !== 'withdrawn') team.status = 'forming';
      await expireTeamInviteNotifications({
        teamId: team._id,
        inviteeIds: [uid],
        reason: 'cancelled',
      });
    }

    await team.save();
    settled += 1;
  }

  return { settled };
}

module.exports = {
  settleTeamPendingCommunityApproval,
};
