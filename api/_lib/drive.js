'use strict';
/**
 * Google Drive intake — ONE folder, "Humble Home Receipts".
 *
 * Staff drop receipt photos into that one Drive folder; the daily
 * job (api/cron/drive-receipts.js) lists new images there, downloads
 * them, reads them with Gemini Flash (free tier) and stores the read
 * as a pending receipt for staff to check — it never creates an
 * order by itself, and never sends anything.
 *
 * Auth reuses the Firebase service account already in Vercel
 * (FIREBASE_SERVICE_ACCOUNT_JSON): the folder must be SHARED with
 * that service account's email (Viewer is enough) — see
 * SETUP-GEMINI-FREE-READER.md. No new Google Cloud project, no new
 * key, no billing. The Drive API is called over plain REST with an
 * access token from google-auth-library, so no extra Google SDK is
 * needed.
 *
 * Env vars:
 *   DRIVE_RECEIPTS_FOLDER_ID — the folder's Drive ID (the part
 *     after /folders/ in its Drive link). No folder ID, no intake.
 *   FIREBASE_SERVICE_ACCOUNT_JSON — already used by the store.
 */
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';

function driveFolderId() {
  return String(process.env.DRIVE_RECEIPTS_FOLDER_ID || '').trim() || null;
}

function serviceAccountFromEnv() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try { return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON); } catch (e) { return null; }
  }
  if (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY) {
    return {
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    };
  }
  return null;
}

function driveConfigured() {
  return Boolean(driveFolderId() && serviceAccountFromEnv());
}

async function driveAccessToken() {
  const account = serviceAccountFromEnv();
  if (!account) { throw new Error('Drive is not configured (no service account).'); }
  const { GoogleAuth } = require('google-auth-library');
  const auth = new GoogleAuth({
    credentials: account,
    scopes: ['https://www.googleapis.com/auth/drive.readonly'],
  });
  const client = await auth.getClient();
  const token = await client.getAccessToken();
  const accessToken = token && token.token ? token.token : token;
  if (!accessToken) { throw new Error('Could not get a Google Drive access token.'); }
  return accessToken;
}

async function driveFetch(path, accessToken, fetchImpl) {
  const fetchFn = fetchImpl || fetch;
  const res = await fetchFn(DRIVE_API_BASE + path, {
    headers: { Authorization: 'Bearer ' + accessToken },
  });
  if (!res.ok) {
    const err = new Error('Google Drive request failed (HTTP ' + res.status + ').');
    err.status = res.status;
    throw err;
  }
  return res;
}

/** Newest-first list of image files in the receipts folder. */
async function listReceiptImages({ fetchImpl, getToken } = {}) {
  const folderId = driveFolderId();
  if (!folderId) { throw new Error('DRIVE_RECEIPTS_FOLDER_ID is not set.'); }
  const accessToken = getToken ? await getToken() : await driveAccessToken();
  const q = encodeURIComponent(
    "'" + folderId + "' in parents and trashed = false and mimeType contains 'image/'"
  );
  const res = await driveFetch(
    '/files?q=' + q + '&orderBy=createdTime%20desc&pageSize=50' +
    '&fields=files(id,name,mimeType,createdTime,webViewLink)',
    accessToken, fetchImpl
  );
  const body = await res.json();
  return (body.files || []).map((f) => ({
    id: f.id, name: f.name, mimeType: f.mimeType,
    createdTime: f.createdTime, webViewLink: f.webViewLink,
  }));
}

/** Download one image file as a Buffer (+ its mime type). */
async function downloadReceiptImage(fileId, { fetchImpl, getToken } = {}) {
  const accessToken = getToken ? await getToken() : await driveAccessToken();
  const res = await driveFetch('/files/' + encodeURIComponent(fileId) + '?alt=media', accessToken, fetchImpl);
  const buf = Buffer.from(await res.arrayBuffer());
  const mimeType = (res.headers && res.headers.get) ? (res.headers.get('content-type') || 'image/jpeg') : 'image/jpeg';
  return { buffer: buf, mimeType };
}

module.exports = {
  DRIVE_API_BASE, driveFolderId, driveConfigured, serviceAccountFromEnv,
  driveAccessToken, listReceiptImages, downloadReceiptImage,
};
