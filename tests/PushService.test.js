const Test = require('node:test');
const Assert = require('node:assert/strict');
const PushRepository = require('../src/Server/Repositories/PushRepository');
const PushService = require('../src/Server/Services/PushService');
const UserRepository = require('../src/Server/Repositories/UserRepository');
const SocialService = require('../src/Server/Services/SocialService');

function CreateSub(Suffix = '1') {
  return {
    endpoint: `https://push.example.com/sub/${Suffix}`,
    keys: {
      p256dh: `key_p256dh_${Suffix}`,
      auth: `key_auth_${Suffix}`
    }
  };
}

Test('PushRepository validates, stores, reassigns, and removes subscriptions cleanly', () => {
  const Repo = new PushRepository(10, 2);

  Assert.equal(Repo.SaveSubscription('u1', { endpoint: 'http://insecure.local', keys: { p256dh: 'a', auth: 'b' } }), false);
  Assert.equal(Repo.SaveSubscription('u1', CreateSub('a'), 'tr'), true);
  Assert.equal(Repo.SaveSubscription('u1', CreateSub('b'), 'en'), true);
  Assert.equal(Repo.GetByUserId('u1').length, 2);

  // Exceeding MaxDevicesPerUser evicts oldest endpoint
  Assert.equal(Repo.SaveSubscription('u1', CreateSub('c'), 'tr'), true);
  const Entries = Repo.GetByUserId('u1');
  Assert.equal(Entries.length, 2);
  Assert.deepEqual(Entries.map((E) => E.Subscription.endpoint), [
    'https://push.example.com/sub/b',
    'https://push.example.com/sub/c'
  ]);

  // Reassigning an endpoint to another user removes it from the old owner
  Assert.equal(Repo.SaveSubscription('u2', CreateSub('b'), 'tr'), true);
  Assert.equal(Repo.GetByUserId('u1').length, 1);
  Assert.equal(Repo.GetByUserId('u2').length, 1);

  Assert.equal(Repo.RemoveEndpoint('https://push.example.com/sub/b'), true);
  Assert.equal(Repo.GetByUserId('u2').length, 0);
});

Test('PushService sends localized payloads and prunes expired 410 subscriptions', async () => {
  const Repo = new PushRepository();
  Repo.SaveSubscription('u_tr', CreateSub('tr1'), 'tr');
  Repo.SaveSubscription('u_tr', CreateSub('tr_dead'), 'tr');

  const Sent = [];
  const MockTransport = {
    generateVAPIDKeys: () => ({ publicKey: 'pub_test', privateKey: 'priv_test' }),
    setVapidDetails: () => {},
    sendNotification: async (Sub, Body) => {
      if (Sub.endpoint.endsWith('tr_dead')) {
        const Err = new Error('Gone');
        Err.statusCode = 410;
        throw Err;
      }
      Sent.push({ Endpoint: Sub.endpoint, Payload: JSON.parse(Body) });
    }
  };

  const Service = new PushService(Repo, { Transport: MockTransport, SilentLog: true });
  Assert.equal(Service.GetPublicKey(), 'pub_test');

  await Service.SendToUser('u_tr', (Locale) => ({
    Title: Locale === 'tr' ? 'Yeni Mesaj' : 'New Message',
    Body: 'Deneme',
    Url: '/messages',
    Tag: 'abalone-dm-u2'
  }));

  Assert.equal(Sent.length, 1);
  Assert.equal(Sent[0].Payload.Title, 'Yeni Mesaj');
  Assert.equal(Repo.GetByUserId('u_tr').length, 1);
  Assert.equal(Repo.GetByUserId('u_tr')[0].Subscription.endpoint, 'https://push.example.com/sub/tr1');
});

Test('SocialService triggers Web Push when target socket is backgrounded', async () => {
  const PushRepo = new PushRepository();
  PushRepo.SaveSubscription('u_ios', CreateSub('ios1'), 'tr');

  const Delivered = [];
  const MockTransport = {
    generateVAPIDKeys: () => ({ publicKey: 'pub_test', privateKey: 'priv_test' }),
    setVapidDetails: () => {},
    sendNotification: async (Sub, Body) => {
      Delivered.push({ Endpoint: Sub.endpoint, Payload: JSON.parse(Body) });
    }
  };

  const PushSvc = new PushService(PushRepo, { Transport: MockTransport, SilentLog: true });
  const UserRepo = new UserRepository();
  const Emitted = [];
  const Emitter = {
    Broadcast: () => {},
    ToSocket: (Sid, Ev, Data) => Emitted.push({ Sid, Ev, Data })
  };
  const SocialSvc = new SocialService(UserRepo, Emitter, null, null, PushSvc);

  SocialSvc.RegisterUser({ id: 'sock_sender', data: {} }, { UserId: 'u_sender', Username: 'Mustafa' });
  SocialSvc.RegisterUser({ id: 'sock_ios', data: {} }, { UserId: 'u_ios', Username: 'Arkadas', Backgrounded: true });

  const Res = SocialSvc.SendDirectMessage('u_sender', 'u_ios', 'Selam iOS!');
  Assert.equal(Res.Ok, true);
  Assert.equal(Emitted.some((E) => E.Sid === 'sock_ios' && E.Ev === 'DirectMessageReceived'), true);

  await new Promise((R) => setTimeout(R, 10));
  Assert.equal(Delivered.length, 1);
  Assert.equal(Delivered[0].Payload.Body, 'Mustafa: Selam iOS!');
});
