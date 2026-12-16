import { serve } from 'https://deno.land/std@0.224.0/http/server.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://bluetmobcompany-glitch.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Vary': 'Origin',
}

function base64Url(value: Uint8Array | string) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function decodePart(part: string) {
  const normalized = part.replace(/-/g, '+').replace(/_/g, '/')
  return JSON.parse(atob(normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')))
}

async function verifyFirebaseToken(token: string, projectId: string) {
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('Invalid Firebase ID token.')
  const header = decodePart(parts[0])
  const claims = decodePart(parts[1])
  if (header.alg !== 'RS256' || !header.kid) throw new Error('Unsupported Firebase token signature.')
  const now = Math.floor(Date.now() / 1000)
  if (claims.aud !== projectId || claims.iss !== `https://securetoken.google.com/${projectId}` || !claims.sub || claims.exp <= now || claims.iat > now + 60) {
    throw new Error('Firebase token is expired or belongs to another project.')
  }
  const keysResponse = await fetch('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
  if (!keysResponse.ok) throw new Error('Could not verify Firebase token.')
  const keys = await keysResponse.json()
  const jwk = keys.keys.find((key: { kid: string }) => key.kid === header.kid)
  if (!jwk) throw new Error('Firebase signing key was not found.')
  const publicKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'])
  const signature = Uint8Array.from(atob(parts[2].replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(parts[2].length / 4) * 4, '=')), (char) => char.charCodeAt(0))
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', publicKey, signature, new TextEncoder().encode(`${parts[0]}.${parts[1]}`))
  if (!valid) throw new Error('Firebase token signature is invalid.')
  return claims
}

async function googleAccessToken(serviceAccount: { client_email: string; private_key: string; token_uri?: string }) {
  const now = Math.floor(Date.now() / 1000)
  const assertion = `${base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64Url(JSON.stringify({ iss: serviceAccount.client_email, scope: 'https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/cloud-platform', aud: serviceAccount.token_uri || 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))}`
  const pem = serviceAccount.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g, '')
  const der = Uint8Array.from(atob(pem), (char) => char.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(assertion)))
  const response = await fetch(serviceAccount.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${assertion}.${base64Url(signature)}` }),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error_description || data.error || 'Could not authorize Firebase Admin access.')
  return data.access_token as string
}

serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  const respond = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  if (request.method !== 'POST') return respond({ error: 'Method not allowed.' }, 405)
  try {
    const projectId = Deno.env.get('FIREBASE_PROJECT_ID')
    const serviceAccountValue = Deno.env.get('FIREBASE_ADMIN_SERVICE_ACCOUNT')
    if (!projectId || !serviceAccountValue) throw new Error('Firebase Admin secrets are not configured in Supabase.')
    const authHeader = request.headers.get('Authorization') || ''
    const match = authHeader.match(/^Bearer\s+(.+)$/i)
    if (!match) return respond({ error: 'Sign in first.' }, 401)
    const claims = await verifyFirebaseToken(match[1], projectId)
    const serviceAccount = JSON.parse(serviceAccountValue)
    if (serviceAccount.project_id !== projectId) throw new Error('Firebase service account belongs to a different project.')
    const accessToken = await googleAccessToken(serviceAccount)
    const lookupResponse = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:lookup`, {
      method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: [claims.sub] }),
    })
    const lookup = await lookupResponse.json()
    if (!lookupResponse.ok || !lookup.users?.length) throw new Error(lookup.error?.message || 'Firebase account could not be found.')
    const currentCustomClaims = lookup.users[0].customAttributes ? JSON.parse(lookup.users[0].customAttributes) : {}
    const updateResponse = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${projectId}/accounts:update`, {
      method: 'POST', headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ localId: claims.sub, targetProjectId: projectId, customAttributes: JSON.stringify({ ...currentCustomClaims, role: 'authenticated' }) }),
    })
    const updated = await updateResponse.json()
    if (!updateResponse.ok) throw new Error(updated.error?.message || 'Firebase did not accept the authenticated role claim.')
    return respond({ ready: true })
  } catch (error) {
    console.error('ensure-firebase-role failed:', error instanceof Error ? error.message : 'unknown error')
    return respond({ error: error instanceof Error ? error.message : 'Could not prepare account access.' }, 401)
  }
})
