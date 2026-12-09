'use strict';

const webPush = require('web-push');

const PushStrings = {
  en: {
    Photo: 'Photo',
    Voice: 'Voice message',
    NewMessageTitle: 'New Message',
    FriendReqTitle: 'Friend Request',
    FriendReqBody: '{Name} sent you a friend request.',
    FriendAcceptedTitle: 'Friends',
    FriendAcceptedBody: '{Name} accepted your friend request.'
  },
  tr: {
    Photo: 'Fotoğraf',
    Voice: 'Sesli mesaj',
    NewMessageTitle: 'Yeni Mesaj',
    FriendReqTitle: 'Arkadaşlık İsteği',
    FriendReqBody: '{Name} sana arkadaşlık isteği gönderdi.',
    FriendAcceptedTitle: 'Arkadaşlar',
    FriendAcceptedBody: '{Name} arkadaşlık isteğini kabul etti.'
  }
};

function FormatTemplate(Locale, Key, Params = {}) {
  const Dict = PushStrings[Locale === 'tr' ? 'tr' : 'en'];
  let Text = Dict[Key] || PushStrings.en[Key] || Key;
  for (const [ParamKey, ParamValue] of Object.entries(Params)) {
    Text = Text.split(`{${ParamKey}}`).join(String(ParamValue));
  }
  return Text;
}

class PushService {
  constructor(PushRepo, Options = {}) {
    this.Repo = PushRepo;
    this.Transport = Options.Transport || webPush;
    this.Enabled = false;
    this.PublicKey = null;
    this.InitVapid(Options);
  }

  InitVapid(Options) {
    const EnvPublic = (Options.PublicKey || process.env.VAPID_PUBLIC_KEY || '').trim();
    const EnvPrivate = (Options.PrivateKey || process.env.VAPID_PRIVATE_KEY || '').trim();
    const Subject = (Options.Subject || process.env.VAPID_SUBJECT || 'https://github.com/mustafahasturk/abalone-online').trim();

    let PublicKey = EnvPublic;
    let PrivateKey = EnvPrivate;
    let Ephemeral = false;

    if (!PublicKey || !PrivateKey) {
      const Generated = this.Transport.generateVAPIDKeys();
      PublicKey = Generated.publicKey;
      PrivateKey = Generated.privateKey;
      Ephemeral = true;
    }

    try {
      this.Transport.setVapidDetails(Subject, PublicKey, PrivateKey);
      this.PublicKey = PublicKey;
      this.Enabled = true;
      if (Ephemeral && !Options.SilentLog) {
        console.log('[PUSH] Using generated VAPID keys. Set VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY to keep subscriptions across restarts.');
      }
    } catch (Err) {
      this.Enabled = false;
      if (!Options.SilentLog) {
        console.error('[PUSH] Failed to initialize VAPID details:', Err.message);
      }
    }
  }

  GetPublicKey() {
    return this.Enabled ? this.PublicKey : null;
  }

  BuildPreview(Locale, Msg) {
    if (Msg.Text) return Msg.Text;
    if (Msg.Audio) return FormatTemplate(Locale, 'Voice');
    return FormatTemplate(Locale, 'Photo');
  }

  async SendToUser(UserId, BuildPayload) {
    if (!this.Enabled || !this.Repo || !UserId) return;
    const Entries = this.Repo.GetByUserId(UserId);
    if (Entries.length === 0) return;

    await Promise.all(Entries.map(async (Entry) => {
      const Payload = BuildPayload(Entry.Locale);
      if (!Payload) return;
      try {
        await this.Transport.sendNotification(
          Entry.Subscription,
          JSON.stringify(Payload),
          { TTL: 86400 }
        );
      } catch (Err) {
        const Code = Err && Err.statusCode;
        if (Code === 404 || Code === 410) {
          this.Repo.RemoveEndpoint(Entry.Subscription.endpoint);
        } else {
          console.warn('[PUSH] Delivery failed:', Code || 'unknown', Err && (Err.body || Err.message));
        }
      }
    }));
  }

  NotifyDirectMessage(ToUserId, Msg) {
    this.SendToUser(ToUserId, (Locale) => ({
      Title: FormatTemplate(Locale, 'NewMessageTitle'),
      Body: `${Msg.FromUsername}: ${this.BuildPreview(Locale, Msg)}`,
      Url: '/messages',
      Tag: `abalone-dm-${Msg.FromUserId}`
    }));
  }

  NotifyGroupMessage(ToUserId, GroupName, Msg) {
    this.SendToUser(ToUserId, (Locale) => ({
      Title: GroupName || FormatTemplate(Locale, 'NewMessageTitle'),
      Body: `${Msg.FromUsername}: ${this.BuildPreview(Locale, Msg)}`,
      Url: '/messages',
      Tag: `abalone-group-${Msg.GroupId}`
    }));
  }

  NotifyFriendRequest(ToUserId, FromUser) {
    this.SendToUser(ToUserId, (Locale) => ({
      Title: FormatTemplate(Locale, 'FriendReqTitle'),
      Body: FormatTemplate(Locale, 'FriendReqBody', { Name: FromUser.Username }),
      Url: '/friends',
      Tag: `abalone-req-${FromUser.UserId}`
    }));
  }

  NotifyFriendAccepted(ToUserId, UserInfo) {
    this.SendToUser(ToUserId, (Locale) => ({
      Title: FormatTemplate(Locale, 'FriendAcceptedTitle'),
      Body: FormatTemplate(Locale, 'FriendAcceptedBody', { Name: UserInfo.Username }),
      Url: '/friends',
      Tag: `abalone-acc-${UserInfo.UserId}`
    }));
  }
}

module.exports = PushService;
