const { initializeApp } = require('firebase-admin/app')
const { getAuth } = require('firebase-admin/auth')
const { HttpsError, onCall } = require('firebase-functions/v2/https')

initializeApp()

// The caller can set only their own non-privileged Supabase database role.
// Supabase RLS and the database's per-user/staff checks still control all data.
exports.ensureSupabaseRole = onCall(
  { cors: ['https://bluetmobcompany-glitch.github.io'] },
  async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Sign in before preparing database access.')
  }

  const firebaseAuth = getAuth()
  const user = await firebaseAuth.getUser(request.auth.uid)
  if (user.customClaims?.role !== 'authenticated') {
    await firebaseAuth.setCustomUserClaims(user.uid, {
      ...user.customClaims,
      role: 'authenticated',
    })
  }

  return { ready: true }
  },
)
