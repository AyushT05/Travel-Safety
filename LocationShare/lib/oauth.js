// Finishes a Supabase OAuth (Google) sign-in from the deep link the browser returns to the app.
//
// Why this exists: signInWithOAuth() only builds the URL. After Google, Supabase redirects the browser to
// `redirectTo` with the session in the URL (?code=... for PKCE, or #access_token=...&refresh_token=... for implicit).
// detectSessionInUrl is false on React Native, so nothing read that URL and the user stayed signed out.
import { supabase } from './supabase';

let lastHandled = null;

function parseParams(url) {
  const out = {};
  const grab = (str) => {
    for (const pair of str.split('&')) {
      if (!pair) continue;
      const i = pair.indexOf('=');
      const k = decodeURIComponent(i < 0 ? pair : pair.slice(0, i));
      const v = i < 0 ? '' : decodeURIComponent(pair.slice(i + 1).replace(/\+/g, ' '));
      out[k] = v;
    }
  };
  const hashAt = url.indexOf('#');
  const queryAt = url.indexOf('?');
  if (queryAt >= 0) grab(url.slice(queryAt + 1, hashAt >= 0 && hashAt > queryAt ? hashAt : undefined));
  if (hashAt >= 0) grab(url.slice(hashAt + 1));
  return out;
}

export const isAuthCallbackUrl = (url) => typeof url === 'string' && url.includes('auth-callback');

// Returns { ok: true } | { ok: false, error }. Safe to call twice with the same URL.
export async function completeOAuthFromUrl(url) {
  if (!isAuthCallbackUrl(url)) return { ok: false, error: 'Not an auth callback' };
  if (url === lastHandled) return { ok: true };
  lastHandled = url;
  const p = parseParams(url);
  if (p.error || p.error_description) return { ok: false, error: p.error_description || p.error };
  try {
    if (p.code) {
      const { error } = await supabase.auth.exchangeCodeForSession(p.code);
      if (error) throw error;
      return { ok: true };
    }
    if (p.access_token && p.refresh_token) {
      const { error } = await supabase.auth.setSession({ access_token: p.access_token, refresh_token: p.refresh_token });
      if (error) throw error;
      return { ok: true };
    }
    return { ok: false, error: 'Sign-in did not return a session. Check the Supabase redirect URL settings.' };
  } catch (e) {
    lastHandled = null;
    return { ok: false, error: e?.message || 'Could not complete Google sign-in.' };
  }
}
