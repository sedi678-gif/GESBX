// User settings are owned by the receiving profile. Always read the current
// preferences for a protected server operation; never trust sender-supplied flags.
async function getUserPreferences(db, profileId) {
  const snap = await db.doc(`user_settings/${profileId}`).get();
  return snap.data() || {};
}

const notificationKey = {
  message: 'messages', like: 'likes', comment: 'likes', comment_like: 'likes',
  follow: 'followers', alliance: 'alliance', marketing: 'marketing',
};

function notificationAllowed(settings, type) {
  const key = notificationKey[type];
  if (!key) return true; // Calls and invitations have their own controls.
  return key === 'marketing'
    ? settings.notifications?.[key] === true
    : settings.notifications?.[key] !== false;
}

async function canReceiveMessage(db, senderId, recipientId) {
  const prefs = await getUserPreferences(db, recipientId);
  const mode = prefs.privacy?.allowMessagesFrom;
  if (mode === 'none') return false;
  if (mode !== 'followers') return true;
  const follow = await db.doc(`follows/${senderId}_${recipientId}`).get();
  return follow.exists;
}

module.exports = { getUserPreferences, notificationAllowed, canReceiveMessage };
