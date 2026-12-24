// Wraps Firebase Auth with an "invite-based" registration flow, since a
// pure client + Vercel app has no server to run the Firebase Admin SDK
// (which is normally how you'd pre-create staff accounts).
//
// How it works instead:
//   1. The Admin Portal writes a Firestore doc to `users/{email}` with the
//      person's name/role/site and `uid: null` — an "invite".
//   2. The first time that person logs in with their email + a password
//      they choose (on the Sign Up tab), we detect the invite (doc
//      exists, uid is null) and call createUserWithEmailAndPassword to
//      actually create their Firebase Auth account, then link it by
//      writing their uid back onto the doc. If they typed a first/last
//      name on the Sign Up form, that's saved at the same time — letting
//      the person confirm/correct the name an admin guessed when inviting
//      them.
//   3. Every login after that is a normal signInWithEmailAndPassword.
//
// The one bootstrap exception: the super-admin email can self-register with no
// pre-existing invite, since otherwise nobody could ever create the first
// admin account. Every other email needs an admin-created invite first.
//
// IMPORTANT: this file only enforces the invite rule in the client. The
// same rule is mirrored in firestore.rules so it's enforced server-side
// too — see that file and FIREBASE_SETUP.md before going live.

import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  signOut,
  onAuthStateChanged,
  type User as FirebaseUser,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions, clearLocalFirestoreCache } from '../lib/firebase';
import { User, UserRole } from '../types';

// The bootstrap super-admin's email lives only on the server
// (functions/src/index.ts, firestore.rules), not in this public code: the
// login screen learns "this is the bootstrap account" from lookupAccount,
// and the Users screen from the profile's server-set `superAdmin` flag.

// Calls the reclaimAbandonedSignup Cloud Function (functions/src/index.ts)
// — clears an orphaned Firebase Auth account (one whose Firestore profile
// was deleted, so nothing in the app claims it any more) so self-signup can
// create a fresh account instead of failing forever with "email already in
// use." Best-effort: if it's unreachable or the account isn't actually
// reclaimable (still active, or deliberately deactivated by an admin), this
// just returns false and the caller falls back to trying a normal sign-in.
async function tryReclaimAbandonedSignup(emailLower: string): Promise<boolean> {
  if (!functions) return false;
  try {
    const callable = httpsCallable(functions, 'reclaimAbandonedSignup');
    const result = await callable({ email: emailLower });
    return Boolean((result.data as { reclaimed?: boolean } | undefined)?.reclaimed);
  } catch (err) {
    console.error('reclaimAbandonedSignup call failed:', err);
    return false;
  }
}

export type LoginResult =
  | { ok: true; profile: FirestoreUserProfile }
  | {
      ok: false;
      error:
        | 'invalid'
        | 'inactive'
        | 'no-invite'
        | 'popup-closed'
        | 'weak-password'
        | 'invalid-email'
        | 'signup-disabled'
        | 'network'
        | 'too-many-requests'
        | 'profile-setup-failed'
        | 'pending-approval';
    };

// Runs a Firestore write (setDoc/updateDoc) that follows a Firebase Auth
// call that just succeeded — account created, or password verified. Right
// after that Auth call, there's a well-known race in the Firebase web SDK:
// the freshly-issued ID token can take a moment to propagate to Firestore's
// client, so the very next write can get rejected even though the same
// rule would allow it a beat later. Retrying once after a short delay
// covers that window without making a genuinely-denied write (wrong rule,
// wrong data) take any longer to fail for real.
async function writeProfileWithRetry(write: () => Promise<void>): Promise<boolean> {
  try {
    await write();
    return true;
  } catch (err) {
    console.error('Profile write failed, retrying once:', err);
    await new Promise((resolve) => setTimeout(resolve, 600));
    try {
      await write();
      return true;
    } catch (err2) {
      console.error('Profile write failed again after retry:', err2);
      return false;
    }
  }
}

// Turns a raw Firebase Auth error into one of the specific LoginResult
// codes above when it's something the person can actually act on or that
// points at a real setup problem — everything else still collapses to the
// generic 'invalid', but always logged first. Without this, every failure
// from createUserWithEmailAndPassword (a too-short password, the
// Email/Password sign-in provider not being enabled in the Firebase
// Console, a dropped connection, Firebase's own abuse-rate-limiting) showed
// the exact same "Invalid credentials, or this account has been
// deactivated" banner — which is actively misleading on a first-ever
// signup, since there's no prior credential or account to speak of.
function mapAuthError(err: unknown, context: string): LoginResult {
  const e = err as { code?: string; message?: string } | undefined;
  console.error(`${context}:`, e?.code, e?.message);
  switch (e?.code) {
    case 'auth/weak-password':
      return { ok: false, error: 'weak-password' };
    case 'auth/invalid-email':
      return { ok: false, error: 'invalid-email' };
    case 'auth/operation-not-allowed':
      // The Email/Password provider is off in Firebase Console →
      // Authentication → Sign-in method. This blocks EVERY signup, new
      // account or not — if signups are failing for brand-new emails too,
      // check this first.
      return { ok: false, error: 'signup-disabled' };
    case 'auth/network-request-failed':
      return { ok: false, error: 'network' };
    case 'auth/too-many-requests':
      return { ok: false, error: 'too-many-requests' };
    default:
      return { ok: false, error: 'invalid' };
  }
}

interface FirestoreUserProfile {
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  role: UserRole;
  site: string;
  isActive: boolean;
  uid: string | null;
  // Scan-to-Job (StaffIdGate.tsx) — set by an Admin from the Admin Portal,
  // not at signup. Also mirrored onto staffCodes/{CODE} (see
  // usersService.ts) so loginByStaffCode can look a profile up by code
  // before the person is authenticated, the same way the `users/{email}`
  // doc's public `get` lets email login look a profile up by email. Staff
  // ID alone is the credential — there's no PIN in this flow.
  staffCode?: string;
  // Site Access (AdminPortal.tsx's SiteAccessPicker / lib/siteScope.ts) —
  // unset means "Home Site only" (the `site` field above). Was missing
  // from this type entirely, so every login path silently dropped it when
  // building the signed-in person's own currentUser — see
  // watchAuthAndProfile and useAppStore.ts's loginByStaffCode below for
  // where it's actually read now.
  assignedSites?: string[] | 'ALL';
  // Set on staff created by the bulk employee import: their Staff ID is
  // their HR number (not secret), so they must also enter a password.
  requirePassword?: boolean;
  // Open sign-up waiting for an Admin or Manager to approve it (with
  // isActive false). Cleared in effect once isActive is turned on.
  pendingApproval?: boolean;
  superAdmin?: boolean;
}

function userDocRef(email: string) {
  if (!db) throw new Error('Firestore is not configured');
  return doc(db, 'users', email.trim().toLowerCase());
}

// Best-effort split for names that only come as a single string (e.g. a
// Google account's displayName) — first token is the first name, the rest
// is the last name. Not perfect for every naming convention, but keeps
// the firstName/lastName fields populated for search either way.
function splitName(fullName: string): { firstName: string; lastName: string } {
  const trimmed = fullName.trim();
  if (!trimmed) return { firstName: '', lastName: '' };
  const parts = trimmed.split(/\s+/);
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
}

// What the login screen may know before sign-in (lookupAccount in
// functions/src/index.ts). Profiles aren't readable until you're signed
// in (firestore.rules). null = the lookup itself failed (offline, or the
// function isn't deployed yet) — callers then fall back to a plain
// sign-in attempt.
interface AccountLookup {
  exists: boolean;
  // No profile yet, and this is the bootstrap super-admin's email.
  bootstrap?: boolean;
  activated?: boolean;
  isActive?: boolean;
  pendingApproval?: boolean;
  email?: string;
}
async function lookupAccount(params: { email: string } | { staffCode: string }): Promise<AccountLookup | null> {
  if (!functions) return null;
  try {
    const result = await httpsCallable(functions, 'lookupAccount')(params);
    return (result.data as AccountLookup) || { exists: false };
  } catch (err) {
    console.error('lookupAccount failed:', err);
    return null;
  }
}

// Your own profile, read right after signing in (allowed even while it
// waits for approval).
async function readOwnProfile(emailLower: string): Promise<FirestoreUserProfile | null> {
  const snap = await getDoc(userDocRef(emailLower));
  return snap.exists() ? (snap.data() as FirestoreUserProfile) : null;
}

// Signed in, but the profile says no: say why and end the session.
async function refuse(profile: FirestoreUserProfile | null): Promise<LoginResult | null> {
  if (!profile) {
    if (auth) await signOut(auth);
    return { ok: false, error: 'invalid' };
  }
  if (profile.isActive === false) {
    if (auth) await signOut(auth);
    return { ok: false, error: profile.pendingApproval ? 'pending-approval' : 'inactive' };
  }
  return null;
}

// Open sign-up profile: default frontline role at the placeholder site,
// inactive until an Admin or Manager approves it (firestore.rules only
// accepts exactly this shape).
function pendingProfile(emailLower: string, uid: string, firstName: string, lastName: string): FirestoreUserProfile {
  return {
    name: `${firstName} ${lastName}`.trim(),
    firstName,
    lastName,
    email: emailLower,
    role: 'FOOD_SAFETY_TECHNICIAN',
    site: 'site-1',
    isActive: false,
    pendingApproval: true,
    uid,
  };
}

export async function loginOrRegister(
  email: string,
  password: string,
  firstName?: string,
  lastName?: string
): Promise<LoginResult> {
  if (!auth || !db) return { ok: false, error: 'invalid' };
  const emailLower = email.trim().toLowerCase();
  const ref = userDocRef(emailLower);
  const info = await lookupAccount({ email: emailLower });

  // Lookup unavailable: an existing account can still sign in normally;
  // nothing new is created without knowing whether an invite exists.
  if (info === null) {
    try {
      await signInWithEmailAndPassword(auth, emailLower, password);
    } catch (err) {
      return err?.code === 'auth/network-request-failed' ? { ok: false, error: 'network' } : { ok: false, error: 'invalid' };
    }
    const profile = await readOwnProfile(emailLower);
    return (await refuse(profile)) || { ok: true, profile: profile! };
  }

  if (info.exists) {
    if (info.pendingApproval) return { ok: false, error: 'pending-approval' };
    if (info.isActive === false) return { ok: false, error: 'inactive' };

    if (info.activated) {
      // Already activated — normal sign-in. Always the normalized email:
      // Firebase Auth was created with it.
      try {
        await signInWithEmailAndPassword(auth, emailLower, password);
      } catch {
        return { ok: false, error: 'invalid' };
      }
      const profile = await readOwnProfile(emailLower);
      return (await refuse(profile)) || { ok: true, profile: profile! };
    }

    // Invited but never logged in yet: this login *creates* the account,
    // using whatever password they just typed. If they entered a name
    // on the Sign Up form, save it now — it's more authoritative than
    // whatever the admin guessed when creating the invite.
    const nameUpdate =
      firstName && lastName
        ? { firstName, lastName, name: `${firstName} ${lastName}`.trim() }
        : {};
    let cred;
    try {
      cred = await createUserWithEmailAndPassword(auth, emailLower, password);
    } catch (err) {
      // The Auth account can already exist if a previous attempt created
      // it but failed before the profile update below — sign in with what
      // they typed and finish the activation.
      if (err?.code === 'auth/email-already-in-use' || err?.code === 'auth/credential-already-in-use') {
        try {
          cred = await signInWithEmailAndPassword(auth, emailLower, password);
        } catch {
          return { ok: false, error: 'invalid' };
        }
      } else {
        return mapAuthError(err, 'loginOrRegister: invite activation failed');
      }
    }
    // Auth succeeded — the credentials are proven correct from here on.
    const uid = cred.user.uid;
    const current = await readOwnProfile(emailLower);
    if (current && !current.uid) {
      const wrote = await writeProfileWithRetry(() => updateDoc(ref, { uid, ...nameUpdate }));
      if (!wrote) return { ok: false, error: 'profile-setup-failed' };
    }
    const profile = await readOwnProfile(emailLower);
    return (await refuse(profile)) || { ok: true, profile: profile! };
  }

  if (info.bootstrap) {
    // Bootstrap path: no invite exists yet because nobody could have
    // created one. Create both the Auth account and its Firestore profile.
    const fn = firstName || 'Admin';
    const ln = lastName || '';
    let cred;
    try {
      cred = await createUserWithEmailAndPassword(auth, emailLower, password);
    } catch {
      try {
        cred = await signInWithEmailAndPassword(auth, emailLower, password);
      } catch {
        return { ok: false, error: 'invalid' };
      }
    }
    const profile: FirestoreUserProfile = {
      name: `${fn} ${ln}`.trim(),
      firstName: fn,
      lastName: ln,
      email: emailLower,
      role: 'ADMIN',
      site: '',
      isActive: true,
      superAdmin: true,
      uid: cred.user.uid,
    };
    const wrote = await writeProfileWithRetry(() => setDoc(ref, profile));
    if (!wrote) return { ok: false, error: 'profile-setup-failed' };
    return { ok: true, profile };
  }

  // Open sign-up: the account is created, then waits for an Admin or
  // Manager to approve it (Users → Active). First name is required.
  if (!firstName?.trim()) {
    return { ok: false, error: 'invalid' };
  }
  const fn = firstName.trim();
  const ln = (lastName || '').trim();
  let cred;
  try {
    cred = await createUserWithEmailAndPassword(auth, emailLower, password);
  } catch (err) {
    // An orphaned Auth account (deleted profile, or a sign-up that never
    // wrote its profile) is cleared server-side and created again.
    if ((err?.code === 'auth/email-already-in-use' || err?.code === 'auth/credential-already-in-use')
      && await tryReclaimAbandonedSignup(emailLower)) {
      try {
        cred = await createUserWithEmailAndPassword(auth, emailLower, password);
      } catch {
        return { ok: false, error: 'invalid' };
      }
    } else if (err?.code === 'auth/email-already-in-use' || err?.code === 'auth/credential-already-in-use') {
      return { ok: false, error: 'invalid' };
    } else {
      return mapAuthError(err, 'loginOrRegister: self-signup failed');
    }
  }
  const profile = pendingProfile(emailLower, cred.user.uid, fn, ln);
  const wrote = await writeProfileWithRetry(async () => {
    // The server trigger (createUserProfile) may have written the same
    // pending profile first.
    if (await readOwnProfile(emailLower)) return;
    await setDoc(ref, profile);
  });
  await signOut(auth);
  if (!wrote) return { ok: false, error: 'profile-setup-failed' };
  return { ok: false, error: 'pending-approval' };
}

// Google Sign-In: an invited or existing account signs straight in; a new
// Google account gets a pending profile and waits for approval, like
// email sign-up.
export async function loginWithGoogle(): Promise<LoginResult> {
  if (!auth || !db) return { ok: false, error: 'invalid' };

  let firebaseUser;
  try {
    const cred = await signInWithPopup(auth, new GoogleAuthProvider());
    firebaseUser = cred.user;
  } catch (err) {
    if (err?.code === 'auth/popup-closed-by-user' || err?.code === 'auth/cancelled-popup-request') {
      return { ok: false, error: 'popup-closed' };
    }
    return { ok: false, error: 'invalid' };
  }

  const emailLower = (firebaseUser.email || '').toLowerCase();
  if (!emailLower) {
    await signOut(auth);
    return { ok: false, error: 'invalid' };
  }

  const ref = userDocRef(emailLower);
  const existing = await readOwnProfile(emailLower);

  if (existing) {
    const refused = await refuse(existing);
    if (refused) return refused;
    if (!existing.uid) {
      // Invited but never activated: this Google sign-in activates it.
      const nameUpdate =
        !existing.firstName && firebaseUser.displayName
          ? { ...splitName(firebaseUser.displayName), name: firebaseUser.displayName }
          : {};
      await updateDoc(ref, { uid: firebaseUser.uid, ...nameUpdate });
      return { ok: true, profile: { ...existing, ...nameUpdate, uid: firebaseUser.uid } };
    }
    return { ok: true, profile: existing };
  }

  if ((await lookupAccount({ email: emailLower }))?.bootstrap) {
    const { firstName, lastName } = splitName(firebaseUser.displayName || 'Admin');
    const profile: FirestoreUserProfile = {
      name: firebaseUser.displayName || 'Admin',
      firstName,
      lastName,
      email: emailLower,
      role: 'ADMIN',
      site: '',
      isActive: true,
      superAdmin: true,
      uid: firebaseUser.uid,
    };
    await setDoc(ref, profile);
    return { ok: true, profile };
  }

  const { firstName, lastName } = splitName(firebaseUser.displayName || emailLower.split('@')[0]);
  await writeProfileWithRetry(async () => {
    if (await readOwnProfile(emailLower)) return;
    await setDoc(ref, pendingProfile(emailLower, firebaseUser.uid, firstName, lastName));
  });
  await signOut(auth);
  return { ok: false, error: 'pending-approval' };
}

export type StaffCodeLoginResult =
  | { ok: true; profile: FirestoreUserProfile }
  | { ok: false; error: 'unknown-id' | 'inactive' | 'password-required' | 'wrong-password' | 'pending-approval' };

// Staff ID login (StaffIdGate.tsx): Staff ID + password, always. The
// Staff ID is an HR number other people know, so it is never enough on
// its own (the old "Staff ID alone" token login is gone). The code is
// resolved to its login email by lookupAccount, then it's a normal
// email/password sign-in. Accounts that never had a password get one from
// an Admin or Manager (Users → Reset login).
export async function loginByStaffCode(staffCode: string, password?: string): Promise<StaffCodeLoginResult> {
  if (!db || !auth) return { ok: false, error: 'unknown-id' };
  const codeUpper = staffCode.trim().toUpperCase();
  try {
    const info = await lookupAccount({ staffCode: codeUpper });
    // Lookup unavailable: imported staff use a predictable login email.
    const email = info === null ? `${codeUpper.toLowerCase()}@staff.psu.local` : info.email;
    if (info && !info.exists) return { ok: false, error: 'unknown-id' };
    if (info?.pendingApproval) return { ok: false, error: 'pending-approval' };
    if (info && info.isActive === false) return { ok: false, error: 'inactive' };
    if (!email) return { ok: false, error: 'unknown-id' };
    if (!password) return { ok: false, error: 'password-required' };
    try {
      await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
    } catch {
      return { ok: false, error: info === null ? 'unknown-id' : 'wrong-password' };
    }
    const profile = await readOwnProfile(email.trim().toLowerCase());
    if (!profile) {
      await signOut(auth);
      return { ok: false, error: 'unknown-id' };
    }
    if (profile.isActive === false) {
      await signOut(auth);
      return { ok: false, error: profile.pendingApproval ? 'pending-approval' : 'inactive' };
    }
    return { ok: true, profile };
  } catch (err) {
    console.error('loginByStaffCode failed:', err);
    return { ok: false, error: 'unknown-id' };
  }
}

export async function logout() {
  if (!auth) return;
  await signOut(auth);
  // Persistent Firestore cache (lib/firebase.ts): don't leave this
  // account's data on the device for whoever uses the phone next.
  await clearLocalFirestoreCache();
}

// Restores a session on page reload and keeps the current user's profile
// (role, active status, etc.) live — so if an admin changes someone's role
// or deactivates them while they're logged in, it takes effect immediately
// without needing a manual refresh.
//
// Mobile "logged out after switching apps/tabs" fix: when a phone browser
// backgrounds or discards the tab and the person comes back, Firestore may
// (a) hand us a cache-only snapshot that says the profile doc "doesn't
// exist" before the server has answered, or (b) error the listener while
// the connection/token is being re-established. Both used to be treated as
// "signed out" — onChange(null) — which dropped them to the Login screen
// even though Firebase Auth still had a perfectly valid session. Now only
// the SERVER saying the profile is gone, an admin deactivating them, or a
// real Auth sign-out ends the session; transient states keep the last
// known user and re-subscribe.
export function watchAuthAndProfile(
  onChange: (user: User | null) => void
): () => void {
  if (!auth || !db) {
    onChange(null);
    return () => {};
  }

  let unsubProfile: (() => void) | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let currentFirebaseUser: FirebaseUser | null = null;
  let hasDeliveredUser = false;

  const clearRetry = () => {
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
  };

  const stopProfile = () => {
    clearRetry();
    if (unsubProfile) {
      unsubProfile();
      unsubProfile = null;
    }
  };

  const subscribeProfile = (firebaseUser: FirebaseUser, attempt: number) => {
    stopProfile();
    const ref = userDocRef(firebaseUser.email!);
    unsubProfile = onSnapshot(
      ref,
      { includeMetadataChanges: true },
      (snap) => {
        if (currentFirebaseUser !== firebaseUser) return;
        const fromCache = snap.metadata.fromCache;
        if (!snap.exists()) {
          // Cache-only "missing" (offline / tab just resumed) isn't proof
          // the account is gone — wait for the server's answer.
          if (fromCache) return;
          hasDeliveredUser = false;
          onChange(null);
          return;
        }
        const data = snap.data() as FirestoreUserProfile;
        if (data.isActive === false) {
          hasDeliveredUser = false;
          onChange(null);
          logout();
          return;
        }
        hasDeliveredUser = true;
        onChange({
          id: firebaseUser.uid,
          name: data.name,
          firstName: data.firstName || '',
          lastName: data.lastName || '',
          email: data.email,
          role: data.role,
          site: data.site,
          isActive: data.isActive,
          staffCode: data.staffCode,
          assignedSites: data.assignedSites,
        });
      },
      (err) => {
        console.error('watchAuthAndProfile profile listener failed, retrying:', err);
        if (currentFirebaseUser !== firebaseUser) return;
        unsubProfile = null;
        // Keep whoever is already signed in on screen and quietly retry.
        // Only on the very first load (nobody shown yet) do we eventually
        // give up, so the app never sits on the loading spinner forever.
        if (!hasDeliveredUser && attempt >= 3) {
          onChange(null);
          return;
        }
        const delay = Math.min(30000, 1000 * 2 ** attempt);
        retryTimer = setTimeout(() => subscribeProfile(firebaseUser, attempt + 1), delay);
      }
    );
  };

  const unsubAuth = onAuthStateChanged(auth, (firebaseUser: FirebaseUser | null) => {
    stopProfile();
    currentFirebaseUser = firebaseUser;
    hasDeliveredUser = false;
    if (!firebaseUser || !firebaseUser.email) {
      onChange(null);
      return;
    }
    subscribeProfile(firebaseUser, 0);
  });

  // Coming back to the tab: if the listener died while we were away,
  // re-attach right away instead of waiting out the backoff.
  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    if (currentFirebaseUser && !unsubProfile) subscribeProfile(currentFirebaseUser, 0);
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onVisible);

  return () => {
    unsubAuth();
    stopProfile();
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', onVisible);
  };
}
