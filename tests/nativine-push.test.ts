import assert from 'node:assert/strict';
import {
  computeNativineUserTags,
  detectPushPlatform,
  disablePushNotifications,
  enablePushNotificationsExplicitly,
  isNativineNativeApp,
  resolvePlanTag,
  silentCheckPushStatus,
} from '../src/services/nativinePushService';

let passed = 0;
async function runTest(name: string, fn: () => void | Promise<void>) {
  await fn();
  passed += 1;
  console.log(`PASS: ${name}`);
}

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

function setupMockEnvironment(opts?: {
  androidBridge?: boolean;
  iosBridge?: boolean;
  hasNotification?: boolean;
  notificationPermission?: 'default' | 'granted' | 'denied';
}) {
  const storage = createMemoryStorage();
  const win: any = {
    localStorage: storage,
    setTimeout,
    clearTimeout,
  };

  if (opts?.androidBridge) {
    win.NativinePush = {
      subscribe: () => {},
      unsubscribe: () => {},
      isSubscribed: () => {},
      setTag: () => {},
      setExternalUserId: () => {},
    };
  }
  if (opts?.iosBridge) {
    win.webkit = {
      messageHandlers: {
        nativine: {
          postMessage: () => {},
        },
      },
    };
  }

  const doc: any = {
    querySelector: () => null,
    head: {
      appendChild: () => {},
    },
    createElement: () => ({
      dataset: {},
      addEventListener: () => {},
    }),
  };

  (globalThis as any).window = win;
  (globalThis as any).document = doc;

  if (opts?.hasNotification) {
    (globalThis as any).Notification = {
      permission: opts.notificationPermission || 'default',
      requestPermission: async () => opts.notificationPermission || 'default',
    };
  } else {
    delete (globalThis as any).Notification;
  }

  return { win, doc, storage };
}

async function main() {
  await runTest('resolvePlanTag and computeNativineUserTags map Silver/Gold active to pro without PII', () => {
    assert.equal(resolvePlanTag({ uid: 'u1', subscriptionTier: 'gold', subscriptionStatus: 'active' }), 'pro');
    assert.equal(resolvePlanTag({ uid: 'u1', subscriptionTier: 'silver', subscriptionStatus: 'active' }), 'pro');
    assert.equal(resolvePlanTag({ uid: 'u1', subscriptionTier: 'bronze', subscriptionStatus: 'active' }), 'bronze');
    assert.equal(resolvePlanTag({ uid: 'u1', subscriptionTier: 'gold', subscriptionStatus: 'expired' }), 'free');
    assert.equal(resolvePlanTag({ uid: 'u1', role: 'admin', subscriptionTier: 'gold', subscriptionStatus: 'active' }), 'admin');

    const tags = computeNativineUserTags({
      uid: 'uid_secret_123',
      role: 'member',
      status: 'approved',
      subscriptionTier: 'gold',
      subscriptionStatus: 'active',
    });
    assert.deepEqual(tags, {
      plan: 'pro',
      tier: 'gold',
      role: 'member',
      member_status: 'approved',
    });
    assert.equal('email' in tags, false);
    assert.equal('phone' in tags, false);
  });

  await runTest('Platform detection accurately identifies Nativine Android, iOS, and Web', () => {
    setupMockEnvironment({ androidBridge: true });
    assert.equal(detectPushPlatform(), 'nativine-android');
    assert.equal(isNativineNativeApp(), true);

    setupMockEnvironment({ iosBridge: true });
    assert.equal(detectPushPlatform(), 'nativine-ios');
    assert.equal(isNativineNativeApp(), true);

    setupMockEnvironment({ hasNotification: true });
    assert.equal(detectPushPlatform(), 'web');
    assert.equal(isNativineNativeApp(), false);
  });

  await runTest('Silent status check never calls subscribe() and only reads isSubscribed()', async () => {
    const { win } = setupMockEnvironment({ androidBridge: true });
    let subscribeCalls = 0;
    let isSubscribedCalls = 0;

    win.Nativine = {
      notifications: {
        subscribe: async () => {
          subscribeCalls += 1;
          return { success: true };
        },
        unsubscribe: async () => ({ success: true }),
        isSubscribed: async () => {
          isSubscribedCalls += 1;
          return { subscribed: false };
        },
        setTag: async () => ({ success: true }),
        removeTag: async () => ({ success: true }),
        getTags: async () => ({}),
        setExternalUserId: async () => ({ success: true }),
      },
    };

    const res = await silentCheckPushStatus({ uid: 'user_abc', subscriptionTier: 'silver', subscriptionStatus: 'active' });
    assert.equal(subscribeCalls, 0);
    assert.equal(isSubscribedCalls, 1);
    assert.equal(res.status, 'default');
    assert.equal(res.planTag, 'pro');
  });

  await runTest('Explicit Enable Notifications subscribes, associates UID, and syncs plan tags', async () => {
    const { win } = setupMockEnvironment({ androidBridge: true });
    let subscribed = false;
    let syncedUid = '';
    let syncedTags: Record<string, any> | null = null;

    win.Nativine = {
      notifications: {
        subscribe: async () => {
          subscribed = true;
          return { success: true, subscribed: true, token: 'fcm_tok_123' };
        },
        unsubscribe: async () => ({ success: true }),
        isSubscribed: async () => ({ subscribed }),
        setTag: async (t: Record<string, any>) => {
          syncedTags = t;
          return { success: true };
        },
        removeTag: async () => ({ success: true }),
        getTags: async () => syncedTags || {},
        setExternalUserId: async (id: string) => {
          syncedUid = id;
          return { success: true };
        },
      },
    };

    const res = await enablePushNotificationsExplicitly({
      uid: 'firebase_uid_999',
      role: 'member',
      status: 'approved',
      subscriptionTier: 'gold',
      subscriptionStatus: 'active',
    });

    assert.equal(res.status, 'granted');
    assert.equal(subscribed, true);
    assert.equal(syncedUid, 'firebase_uid_999');
    assert.equal(syncedTags?.plan, 'pro');
    assert.equal(syncedTags?.tier, 'gold');
  });

  await runTest('Permission denial persists choice and prevents repeated permission prompts', async () => {
    const { win } = setupMockEnvironment({ androidBridge: true });
    let subscribeAttempts = 0;

    win.Nativine = {
      notifications: {
        subscribe: async () => {
          subscribeAttempts += 1;
          return { success: false, permission: 'denied', error: 'User denied notification permission' };
        },
        unsubscribe: async () => ({ success: true }),
        isSubscribed: async () => ({ subscribed: false }),
        setTag: async () => ({ success: true }),
        removeTag: async () => ({ success: true }),
        getTags: async () => ({}),
        setExternalUserId: async () => ({ success: true }),
      },
    };

    const firstAttempt = await enablePushNotificationsExplicitly({ uid: 'user_deny_1' });
    assert.equal(firstAttempt.status, 'denied');
    assert.equal(subscribeAttempts, 1);

    // Second explicit attempt without retry flag must NOT re-trigger OS subscribe prompt
    const secondAttempt = await enablePushNotificationsExplicitly({ uid: 'user_deny_1' });
    assert.equal(secondAttempt.status, 'denied');
    assert.equal(secondAttempt.alreadyDecided, true);
    assert.equal(subscribeAttempts, 1);
  });

  await runTest('Subscription timeout/error fails gracefully without locking status as denied', async () => {
    const { win } = setupMockEnvironment({ androidBridge: true });
    win.Nativine = {
      notifications: {
        subscribe: async () => ({ success: false, error: 'Request timed out' }),
        unsubscribe: async () => ({ success: true }),
        isSubscribed: async () => ({ subscribed: false }),
        setTag: async () => ({ success: true }),
        removeTag: async () => ({ success: true }),
        getTags: async () => ({}),
        setExternalUserId: async () => ({ success: true }),
      },
    };

    const res = await enablePushNotificationsExplicitly({ uid: 'user_timeout_1' });
    assert.equal(res.status, 'error');
    assert.match(res.message, /timed out/i);

    const silent = await silentCheckPushStatus({ uid: 'user_timeout_1' });
    assert.equal(silent.status, 'default');
  });

  await runTest('Disable push notifications calls native unsubscribe and resets choice', async () => {
    const { win } = setupMockEnvironment({ androidBridge: true });
    let unsubCalled = false;
    win.Nativine = {
      notifications: {
        subscribe: async () => ({ success: true }),
        unsubscribe: async () => {
          unsubCalled = true;
          return { success: true };
        },
        isSubscribed: async () => ({ subscribed: true }),
        setTag: async () => ({ success: true }),
        removeTag: async () => ({ success: true }),
        getTags: async () => ({}),
        setExternalUserId: async () => ({ success: true }),
      },
    };

    const res = await disablePushNotifications('user_unsub_1');
    assert.equal(res.success, true);
    assert.equal(unsubCalled, true);
  });

  console.log(`\nAll ${passed} Nativine Push notification tests passed.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
