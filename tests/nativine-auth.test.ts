import assert from 'node:assert/strict';
import {
  detectNativineAuthPlatform,
  isNativineCancellationError,
  reauthenticateGoogleUserUnified,
  shouldUseNativineNativeGoogleSignIn,
  signInWithNativineGoogle,
  signOutUnified,
  validateGoogleIdTokenFormat,
} from '../src/services/nativineAuthService';

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function makeFakeJwt(payloadObj: Record<string, unknown>): string {
  const b64url = (obj: unknown) =>
    Buffer.from(JSON.stringify(obj), 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
  return `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url(payloadObj)}.fake_signature_bytes`;
}

async function main() {
  await runTest('detectNativineAuthPlatform distinguishes Nativine Android/iOS from ordinary web browsers', () => {
    assert.equal(detectNativineAuthPlatform({}), 'web');
    assert.equal(
      detectNativineAuthPlatform({ Nativine: { auth: { googleSignIn: async () => ({}) } } }),
      'web'
    );
    assert.equal(
      detectNativineAuthPlatform({ NativineAndroid: { postMessage: () => {} } }),
      'android'
    );
    assert.equal(
      detectNativineAuthPlatform({ NativinePush: { subscribe: () => {} } }),
      'android'
    );
    assert.equal(
      detectNativineAuthPlatform({ nativine: { vibrate: () => {} } }),
      'android'
    );
    assert.equal(
      detectNativineAuthPlatform({ webkit: { messageHandlers: { nativine: { postMessage: () => {} } } } }),
      'ios'
    );
  });

  await runTest('validateGoogleIdTokenFormat accepts valid unexpired JWT and rejects missing/malformed/expired tokens', () => {
    const validToken = makeFakeJwt({
      sub: 'google-sub-1',
      email: 'member@gmail.com',
      exp: Math.floor(Date.now() / 1000) + 3600,
    });
    const expiredToken = makeFakeJwt({
      sub: 'google-sub-1',
      exp: Math.floor(Date.now() / 1000) - 600,
    });

    assert.deepEqual(validateGoogleIdTokenFormat(validToken), {
      valid: true,
      idToken: validToken,
    });
    assert.deepEqual(validateGoogleIdTokenFormat(''), { valid: false, reason: 'missing' });
    assert.deepEqual(validateGoogleIdTokenFormat('not.a.valid-json-jwt'), { valid: false, reason: 'malformed' });
    assert.deepEqual(validateGoogleIdTokenFormat(expiredToken), { valid: false, reason: 'expired' });
  });

  await runTest('signInWithNativineGoogle exchanges native idToken via GoogleAuthProvider.credential and signInWithCredential', async () => {
    const validToken = makeFakeJwt({
      sub: 'existing-sub-999',
      email: 'existing.member@gmail.com',
      exp: Math.floor(Date.now() / 1000) + 1800,
    });

    let persistenceCalled = false;
    let builtFromToken = '';
    let credentialPassedToFirebase: any = null;
    const fakeAuth: any = { app: { name: 'test-app' } };
    const expectedCredential = { providerId: 'google.com', idToken: validToken } as any;
    const expectedUserCred = {
      user: { uid: 'existing_firebase_uid_42', email: 'existing.member@gmail.com' },
    } as any;

    const result = await signInWithNativineGoogle(fakeAuth, {
      bridge: {
        isNativeApp: true,
        isAndroid: true,
        auth: {
          googleSignIn: async () => ({
            email: 'existing.member@gmail.com',
            displayName: 'Existing Member',
            idToken: validToken,
            photoUrl: 'https://example.com/p.png',
          }),
        },
      },
      setPersistenceFn: async () => {
        persistenceCalled = true;
      },
      buildGoogleCredentialFn: ((idToken?: string | null) => {
        builtFromToken = idToken || '';
        return expectedCredential;
      }) as any,
      signInWithCredentialFn: async (_auth, cred) => {
        credentialPassedToFirebase = cred;
        return expectedUserCred;
      },
    });

    assert.equal(result.ok, true);
    if (result.ok) {
      assert.equal(result.platform, 'android');
      assert.equal(result.userCredential.user.uid, 'existing_firebase_uid_42');
    }
    assert.equal(persistenceCalled, true);
    assert.equal(builtFromToken, validToken);
    assert.equal(credentialPassedToFirebase, expectedCredential);
  });

  await runTest('signInWithNativineGoogle never trusts unverified profile payload when idToken is missing', async () => {
    let firebaseCalled = false;
    const res = await signInWithNativineGoogle({} as any, {
      bridge: {
        isNativeApp: true,
        isAndroid: true,
        auth: {
          googleSignIn: async () => ({
            email: 'tahsinullahtusher999@gmail.com',
            displayName: 'Spoofed Profile Without Token',
            idToken: '',
          }),
        },
      },
      signInWithCredentialFn: async () => {
        firebaseCalled = true;
        return {} as any;
      },
    });

    assert.equal(firebaseCalled, false);
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.code, 'nativine/missing-id-token');
    }
  });

  await runTest('signInWithNativineGoogle handles user cancellation cleanly without throwing', async () => {
    assert.equal(isNativineCancellationError({ code: '12501', message: 'SIGN_IN_CANCELLED' }), true);

    const res = await signInWithNativineGoogle({} as any, {
      bridge: {
        isNativeApp: true,
        isAndroid: true,
        auth: {
          googleSignIn: async () => {
            const err: any = new Error('SIGN_IN_CANCELLED');
            err.code = 12501;
            throw err;
          },
        },
      },
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'cancelled');
    }
  });

  await runTest('signInWithNativineGoogle clears native session on expired or rejected tokens', async () => {
    let googleSignOutCalled = 0;
    const expiredToken = makeFakeJwt({ exp: Math.floor(Date.now() / 1000) - 120 });

    const expiredRes = await signInWithNativineGoogle({} as any, {
      bridge: {
        isNativeApp: true,
        isAndroid: true,
        auth: {
          googleSignIn: async () => ({ idToken: expiredToken }),
          googleSignOut: async () => {
            googleSignOutCalled += 1;
          },
        },
      },
    });

    assert.equal(expiredRes.ok, false);
    if (!expiredRes.ok) {
      assert.equal(expiredRes.outcome, 'expired');
    }
    assert.equal(googleSignOutCalled, 1);

    const validToken = makeFakeJwt({ exp: Math.floor(Date.now() / 1000) + 1200 });
    const rejectedRes = await signInWithNativineGoogle({} as any, {
      bridge: {
        isNativeApp: true,
        isAndroid: true,
        auth: {
          googleSignIn: async () => ({ idToken: validToken }),
          googleSignOut: async () => {
            googleSignOutCalled += 1;
          },
        },
      },
      setPersistenceFn: async () => {},
      buildGoogleCredentialFn: (() => ({ providerId: 'google.com' })) as any,
      signInWithCredentialFn: async () => {
        const err: any = new Error('Invalid Firebase credential');
        err.code = 'auth/invalid-credential';
        throw err;
      },
    });

    assert.equal(rejectedRes.ok, false);
    if (!rejectedRes.ok) {
      assert.equal(rejectedRes.code, 'auth/invalid-credential');
    }
    assert.equal(googleSignOutCalled, 2);
  });

  await runTest('reauthenticateGoogleUserUnified uses native credential in Nativine and popup fallback on web', async () => {
    const validToken = makeFakeJwt({ exp: Math.floor(Date.now() / 1000) + 900 });
    let reauthCredCalled = false;
    let reauthPopupCalled = false;

    await reauthenticateGoogleUserUnified({ uid: 'u1' } as any, {
      bridge: {
        isNativeApp: true,
        isAndroid: true,
        auth: {
          googleSignIn: async () => ({ idToken: validToken }),
        },
      },
      buildGoogleCredentialFn: (() => ({ providerId: 'google.com' })) as any,
      reauthenticateWithCredentialFn: async () => {
        reauthCredCalled = true;
        return {} as any;
      },
      reauthenticateWithPopupFn: async () => {
        reauthPopupCalled = true;
        return {} as any;
      },
    });

    assert.equal(reauthCredCalled, true);
    assert.equal(reauthPopupCalled, false);

    assert.equal(shouldUseNativineNativeGoogleSignIn({ bridge: { isNativeApp: false } }), false);
    await reauthenticateGoogleUserUnified({ uid: 'u1' } as any, {
      bridge: { isNativeApp: false },
      reauthenticateWithPopupFn: async () => {
        reauthPopupCalled = true;
        return {} as any;
      },
    });
    assert.equal(reauthPopupCalled, true);
  });

  await runTest('signOutUnified signs out of both Firebase Auth and native Google bridge', async () => {
    let firebaseSignedOut = false;
    let nativineSignedOut = false;

    await signOutUnified({} as any, {
      bridge: {
        isNativeApp: true,
        isAndroid: true,
        auth: {
          googleSignIn: async () => ({}),
          googleSignOut: async () => {
            nativineSignedOut = true;
          },
        },
      },
      signOutFn: async () => {
        firebaseSignedOut = true;
      },
    });

    assert.equal(firebaseSignedOut, true);
    assert.equal(nativineSignedOut, true);
  });

  await runTest('signInWithNativineGoogle maps Android "Init failed: Given String is empty or null" to missing-web-client-id', async () => {
    const res = await signInWithNativineGoogle({} as any, {
      bridge: {
        isNativeApp: true,
        isAndroid: true,
        auth: {
          googleSignIn: async () => {
            throw new Error('Init failed: Given String is empty or null');
          },
        },
      },
    });

    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.equal(res.outcome, 'misconfigured');
      assert.equal(res.code, 'nativine/missing-web-client-id');
      assert.match(res.message, /Web Client ID/i);
    }
  });

  console.log(`\nALL ${passed} NATIVINE AUTH TESTS PASSED`);
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
