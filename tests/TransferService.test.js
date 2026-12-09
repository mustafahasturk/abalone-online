const Test = require('node:test');
const Assert = require('node:assert/strict');
const TransferService = require('../src/Server/Services/TransferService');

Test('TransferService creates one-time 6-char codes and claims bundle once', () => {
  const Svc = new TransferService({ TtlMs: 60000 });
  const Now = 100000;

  const Created = Svc.CreateTransfer({ UserId: 'u_abc', Username: 'Mustafa', Elo: 1200 }, Now);
  Assert.equal(Created.Ok, true);
  Assert.equal(Created.Code.length, 6);

  const Claimed = Svc.ClaimTransfer(Created.Code.toLowerCase(), Now + 5000);
  Assert.equal(Claimed.Ok, true);
  Assert.equal(Claimed.Bundle.UserId, 'u_abc');
  Assert.equal(Claimed.Bundle.Username, 'Mustafa');

  // Second claim must fail (single use)
  const SecondClaim = Svc.ClaimTransfer(Created.Code, Now + 6000);
  Assert.equal(SecondClaim.Ok, false);
  Assert.equal(SecondClaim.ErrorCode, 'TransferNotFound');
});

Test('TransferService expires codes after TTL and rejects invalid bundles', () => {
  const Svc = new TransferService({ TtlMs: 5000 });
  const Now = 200000;

  const Invalid = Svc.CreateTransfer({ Username: 'MissingId' }, Now);
  Assert.equal(Invalid.Ok, false);
  Assert.equal(Invalid.ErrorCode, 'TransferInvalidData');

  const Created = Svc.CreateTransfer({ UserId: 'u_xyz', Username: 'Ali' }, Now);
  Assert.equal(Created.Ok, true);

  const Expired = Svc.ClaimTransfer(Created.Code, Now + 6000);
  Assert.equal(Expired.Ok, false);
  Assert.equal(Expired.ErrorCode, 'TransferNotFound');
});

Test('TransferService tracks claiming device and flags old source device as moved', () => {
  const Svc = new TransferService();
  const Now = 300000;

  const Created = Svc.CreateTransfer(
    { UserId: 'u_move', Username: 'Mustafa' },
    Now,
    { SocketId: 'sock_safari', DeviceId: 'dev_safari' }
  );
  Assert.equal(Created.Ok, true);

  const Claimed = Svc.ClaimTransfer(Created.Code, Now + 1000, 'dev_pwa');
  Assert.equal(Claimed.Ok, true);
  Assert.equal(Claimed.SourceSocketId, 'sock_safari');
  Assert.equal(Claimed.SourceDeviceId, 'dev_safari');

  Assert.equal(Svc.IsAccountMovedForDevice('u_move', 'dev_pwa'), false);
  Assert.equal(Svc.IsAccountMovedForDevice('u_move', 'dev_safari'), true);
});
