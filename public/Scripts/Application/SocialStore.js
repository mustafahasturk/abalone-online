(function (Root) {
  'use strict';

  const PresetColors = [
    ['#81b64c', '#4e7a27'],
    ['#4b83d8', '#29549c'],
    ['#d97706', '#92400e'],
    ['#9333ea', '#581c87'],
    ['#e05252', '#991b1b'],
    ['#0d9488', '#115e59'],
    ['#ec4899', '#9d174d'],
    ['#475569', '#1e293b']
  ];

  const BotProfiles = {
    easy: { NameKey: 'BotNameEasy', Elo: 600, DescKey: 'BotEasyDesc', Color: '#0d9488' },
    medium: { NameKey: 'BotNameMedium', Elo: 1100, DescKey: 'BotMediumDesc', Color: '#4b83d8' },
    hard: { NameKey: 'BotNameHard', Elo: 1650, DescKey: 'BotHardDesc', Color: '#d97706' }
  };

  const SafeImageDataUrlPattern = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
  const TagAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

  function ComputeUserTag(UserId) {
    const Text = String(UserId || '');
    let Hash = 2166136261;
    for (let Index = 0; Index < Text.length; Index++) {
      Hash ^= Text.charCodeAt(Index);
      Hash = Math.imul(Hash, 16777619) >>> 0;
    }
    let Tag = '';
    for (let Step = 0; Step < 4; Step++) {
      Tag += TagAlphabet[Hash % TagAlphabet.length];
      Hash = Math.floor(Hash / TagAlphabet.length);
      if (Hash === 0) Hash = 982451653 + Step;
    }
    return Tag;
  }

  function EscapeHtml(Value) {
    return String(Value == null ? '' : Value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function GetBotName(Difficulty, I18n) {
    const Bot = BotProfiles[Difficulty] || BotProfiles.medium;
    return I18n ? I18n.Translate(Bot.NameKey) : Bot.NameKey;
  }

  function RenderAvatarHtml(Avatar, Name = 'P', ExtraClass = '') {
    const Initial = EscapeHtml((String(Name || 'P').trim()[0] || 'P').toUpperCase());
    if (typeof Avatar === 'string' && SafeImageDataUrlPattern.test(Avatar)) {
      return `<div class="avatar-circle ${ExtraClass}"><img src="${Avatar}" alt="${Initial}" /></div>`;
    }
    let Index = 0;
    if (typeof Avatar === 'string' && Avatar.startsWith('preset:')) {
      Index = Math.abs(parseInt(Avatar.split(':')[1], 10) || 0) % PresetColors.length;
    }
    const [ColorA, ColorB] = PresetColors[Index];
    return `<div class="avatar-circle ${ExtraClass}" style="background:linear-gradient(135deg,${ColorA},${ColorB})"><span>${Initial}</span></div>`;
  }

  function RenderBotAvatarHtml(Difficulty, ExtraClass = '') {
    const Bot = BotProfiles[Difficulty] || BotProfiles.medium;
    return `<div class="avatar-circle bot-av ${ExtraClass}" style="background:${Bot.Color}">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="6" width="16" height="12" rx="3"/><line x1="12" y1="2" x2="12" y2="6"/><circle cx="9" cy="12" r="1.2" fill="#fff"/><circle cx="15" cy="12" r="1.2" fill="#fff"/></svg>
    </div>`;
  }

  function RenderGroupAvatarHtml(Avatar = '', ExtraClass = '') {
    if (typeof Avatar === 'string' && SafeImageDataUrlPattern.test(Avatar)) {
      return `<div class="avatar-circle group-avatar ${ExtraClass}"><img src="${Avatar}" alt="Group" /></div>`;
    }
    return `<div class="avatar-circle group-avatar ${ExtraClass}">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
    </div>`;
  }

  function ResizeImageFile(FileObj) {
    return new Promise((Resolve, Reject) => {
      const Reader = new FileReader();
      Reader.onload = () => {
        const Img = new Image();
        Img.onload = () => {
          const Canvas = document.createElement('canvas');
          Canvas.width = 96;
          Canvas.height = 96;
          const Ctx = Canvas.getContext('2d');
          const MinSide = Math.min(Img.width, Img.height);
          const StartX = (Img.width - MinSide) / 2;
          const StartY = (Img.height - MinSide) / 2;
          Ctx.drawImage(Img, StartX, StartY, MinSide, MinSide, 0, 0, 96, 96);
          let Output = Canvas.toDataURL('image/jpeg', 0.72);
          if (Output.length > 28000) {
            Output = Canvas.toDataURL('image/jpeg', 0.55);
          }
          Resolve(Output);
        };
        Img.onerror = Reject;
        Img.src = Reader.result;
      };
      Reader.onerror = Reject;
      Reader.readAsDataURL(FileObj);
    });
  }

  class SocialStore {
    constructor(Storage, Media = null) {
      this.Storage = Storage;
      this.Media = Media;
      this.UserId = this.ResolveUserId();
      this.DeviceId = this.ResolveDeviceId();
      this.Tag = ComputeUserTag(this.UserId);
      this.DirectMessages = {};
      this.GroupMessages = {};
      this.ReloadFromStorage();
    }

    BuildMessageKey(Msg) {
      if (!Msg) return '';
      if (Msg.MsgId) return `id:${Msg.MsgId}`;
      return `raw:${Msg.Timestamp || 0}_${Msg.FromMe ? 1 : 0}_${Msg.Text || ''}_${Msg.ImageId || ''}_${Msg.AudioId || ''}`;
    }

    MergeMessages(ExistingList = [], IncomingList = []) {
      const MapByKey = new Map();
      const Insert = (Msg) => {
        if (!Msg || typeof Msg !== 'object') return;
        const Key = this.BuildMessageKey(Msg);
        const Prev = MapByKey.get(Key);
        if (!Prev) {
          MapByKey.set(Key, { ...Msg });
          return;
        }
        const NextStatus = (Prev.Status === 'sent' || Msg.Status === 'sent') ? 'sent' : (Msg.Status || Prev.Status);
        MapByKey.set(Key, { ...Prev, ...Msg, Status: NextStatus });
      };
      if (Array.isArray(ExistingList)) ExistingList.forEach(Insert);
      if (Array.isArray(IncomingList)) IncomingList.forEach(Insert);
      return Array.from(MapByKey.values()).sort((A, B) => (A.Timestamp || 0) - (B.Timestamp || 0));
    }

    PersistMessagesMap(StorageKey, MapObj) {
      if (this.Storage.SetJson(StorageKey, MapObj)) return;
      const Trimmed = {};
      Object.keys(MapObj || {}).forEach((ThreadId) => {
        const List = Array.isArray(MapObj[ThreadId]) ? MapObj[ThreadId] : [];
        Trimmed[ThreadId] = List.length > 150 ? List.slice(List.length - 150) : List;
      });
      this.Storage.SetJson(StorageKey, Trimmed);
    }

    async HydrateFromIndexedDb() {
      if (!this.Media || typeof this.Media.LoadAllChatThreads !== 'function') return;
      try {
        const Saved = await this.Media.LoadAllChatThreads();
        const DbDms = (Saved && Saved.DirectMessages) || {};
        const DbGroups = (Saved && Saved.GroupMessages) || {};

        Object.keys(DbDms).forEach((PeerId) => {
          this.DirectMessages[PeerId] = this.MergeMessages(DbDms[PeerId], this.DirectMessages[PeerId] || []);
        });
        Object.keys(DbGroups).forEach((GroupId) => {
          this.GroupMessages[GroupId] = this.MergeMessages(DbGroups[GroupId], this.GroupMessages[GroupId] || []);
        });

        for (const PeerId of Object.keys(this.DirectMessages)) {
          if (!DbDms[PeerId] || this.DirectMessages[PeerId].length > DbDms[PeerId].length) {
            await this.Media.SaveChatThread(`dm:${PeerId}`, this.DirectMessages[PeerId]);
          }
        }
        for (const GroupId of Object.keys(this.GroupMessages)) {
          if (!DbGroups[GroupId] || this.GroupMessages[GroupId].length > DbGroups[GroupId].length) {
            await this.Media.SaveChatThread(`group:${GroupId}`, this.GroupMessages[GroupId]);
          }
        }
      } catch (_) {}
    }

    ReloadFromStorage() {
      this.Username = this.Storage.Get('AbaloneUsername', '');
      this.Avatar = this.Storage.Get('AbaloneAvatar', 'preset:0');
      this.Elo = Number(this.Storage.Get('AbaloneElo', '1000')) || 1000;
      this.Stats = this.Storage.GetJson('AbaloneStats', { Played: 0, Won: 0 });
      this.Friends = this.Storage.GetJson('AbaloneFriends', []);
      this.FriendRequests = this.Storage.GetJson('AbaloneFriendReqs', []);
      const StoredDms = this.Storage.GetJson('AbaloneDms', {});
      Object.keys(StoredDms || {}).forEach((PeerId) => {
        this.DirectMessages[PeerId] = this.MergeMessages(this.DirectMessages[PeerId] || [], StoredDms[PeerId]);
      });
      this.UnreadDms = this.Storage.GetJson('AbaloneUnreadDms', {});
      this.Groups = this.Storage.GetJson('AbaloneGroups', []);
      const StoredGroups = this.Storage.GetJson('AbaloneGroupMsgs', {});
      Object.keys(StoredGroups || {}).forEach((GroupId) => {
        this.GroupMessages[GroupId] = this.MergeMessages(this.GroupMessages[GroupId] || [], StoredGroups[GroupId]);
      });
      this.UnreadGroupMsgs = this.Storage.GetJson('AbaloneUnreadGroupMsgs', {});
      this.MatchHistory = this.Storage.GetJson('AbaloneHistory', []);
    }

    TrimMapForTransfer(MapObj, PerThreadLimit) {
      const Next = {};
      for (const [Key, List] of Object.entries(MapObj || {})) {
        if (!Array.isArray(List)) continue;
        Next[Key] = List.slice(-PerThreadLimit);
      }
      return Next;
    }

    ExportTransferBundle() {
      const Bundle = {
        Version: 1,
        UserId: this.UserId,
        Username: this.Username || '',
        Avatar: this.Avatar || 'preset:0',
        Elo: this.Elo || 1000,
        Stats: this.Stats || { Played: 0, Won: 0 },
        Friends: Array.isArray(this.Friends) ? this.Friends : [],
        FriendRequests: Array.isArray(this.FriendRequests) ? this.FriendRequests : [],
        Groups: Array.isArray(this.Groups) ? this.Groups : [],
        DirectMessages: this.TrimMapForTransfer(this.DirectMessages, 120),
        GroupMessages: this.TrimMapForTransfer(this.GroupMessages, 120),
        UnreadDms: this.UnreadDms || {},
        UnreadGroupMsgs: this.UnreadGroupMsgs || {},
        MatchHistory: Array.isArray(this.MatchHistory) ? this.MatchHistory.slice(0, 25) : [],
        Locale: this.Storage.Get('AbaloneLocale', null),
        Theme: this.Storage.Get('AbaloneTheme', 'dark'),
        Sound: this.Storage.Get('AbaloneSound', 'true')
      };

      const MaxBytes = 400000;
      if (JSON.stringify(Bundle).length > MaxBytes) {
        Bundle.MatchHistory = Bundle.MatchHistory.map((M) => ({ ...M, Snapshots: [] }));
      }
      if (JSON.stringify(Bundle).length > MaxBytes) {
        Bundle.DirectMessages = this.TrimMapForTransfer(Bundle.DirectMessages, 40);
        Bundle.GroupMessages = this.TrimMapForTransfer(Bundle.GroupMessages, 40);
      }
      return Bundle;
    }

    async ImportTransferBundle(Bundle) {
      if (!Bundle || typeof Bundle !== 'object' || typeof Bundle.UserId !== 'string' || !Bundle.UserId.trim()) {
        return false;
      }

      const CleanUserId = Bundle.UserId.trim().slice(0, 40);
      this.UserId = CleanUserId;
      this.Tag = ComputeUserTag(CleanUserId);
      this.Storage.Set('AbaloneUserId', CleanUserId);
      this.Storage.Set('AbaloneUsername', typeof Bundle.Username === 'string' ? Bundle.Username.slice(0, 18) : '');
      this.Storage.Set('AbaloneAvatar', typeof Bundle.Avatar === 'string' ? Bundle.Avatar : 'preset:0');
      this.Storage.Set('AbaloneElo', Math.max(100, Math.min(3500, Number(Bundle.Elo) || 1000)));
      this.Storage.SetJson('AbaloneStats', Bundle.Stats && typeof Bundle.Stats === 'object' ? Bundle.Stats : { Played: 0, Won: 0 });
      this.Storage.SetJson('AbaloneFriends', Array.isArray(Bundle.Friends) ? Bundle.Friends : []);
      this.Storage.SetJson('AbaloneFriendReqs', Array.isArray(Bundle.FriendRequests) ? Bundle.FriendRequests : []);
      this.Storage.SetJson('AbaloneGroups', Array.isArray(Bundle.Groups) ? Bundle.Groups : []);
      this.Storage.SetJson('AbaloneUnreadDms', Bundle.UnreadDms && typeof Bundle.UnreadDms === 'object' ? Bundle.UnreadDms : {});
      this.Storage.SetJson('AbaloneUnreadGroupMsgs', Bundle.UnreadGroupMsgs && typeof Bundle.UnreadGroupMsgs === 'object' ? Bundle.UnreadGroupMsgs : {});
      this.Storage.SetJson('AbaloneHistory', Array.isArray(Bundle.MatchHistory) ? Bundle.MatchHistory.slice(0, 25) : []);

      if (Bundle.Locale === 'tr' || Bundle.Locale === 'en') {
        this.Storage.Set('AbaloneLocale', Bundle.Locale);
      }
      if (Bundle.Theme === 'dark' || Bundle.Theme === 'light') {
        this.Storage.Set('AbaloneTheme', Bundle.Theme);
      }
      if (Bundle.Sound === 'true' || Bundle.Sound === 'false') {
        this.Storage.Set('AbaloneSound', Bundle.Sound);
      }

      this.DirectMessages = Bundle.DirectMessages && typeof Bundle.DirectMessages === 'object' ? Bundle.DirectMessages : {};
      this.GroupMessages = Bundle.GroupMessages && typeof Bundle.GroupMessages === 'object' ? Bundle.GroupMessages : {};
      this.PersistMessagesMap('AbaloneDms', this.DirectMessages);
      this.PersistMessagesMap('AbaloneGroupMsgs', this.GroupMessages);

      if (this.Media && typeof this.Media.SaveChatThread === 'function') {
        for (const [PeerId, List] of Object.entries(this.DirectMessages)) {
          if (Array.isArray(List)) await this.Media.SaveChatThread(`dm:${PeerId}`, List);
        }
        for (const [GroupId, List] of Object.entries(this.GroupMessages)) {
          if (Array.isArray(List)) await this.Media.SaveChatThread(`group:${GroupId}`, List);
        }
      }

      this.ReloadFromStorage();
      return true;
    }

    ResolveUserId() {
      let Id = this.Storage.Get('AbaloneUserId');
      if (!Id) {
        Id = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        this.Storage.Set('AbaloneUserId', Id);
      }
      return Id;
    }

    ResolveDeviceId() {
      let Id = this.Storage.Get('AbaloneDeviceId');
      if (!Id) {
        Id = 'dev_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
        this.Storage.Set('AbaloneDeviceId', Id);
      }
      return Id;
    }

    async ResetAccountAfterTransfer() {
      const OldDms = Object.keys(this.DirectMessages || {});
      const OldGroups = Object.keys(this.GroupMessages || {});
      const NextUserId = 'u_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

      this.UserId = NextUserId;
      this.Tag = ComputeUserTag(NextUserId);
      this.Storage.Set('AbaloneUserId', NextUserId);
      this.Storage.Remove('AbaloneUsername');
      this.Storage.Remove('AbaloneAvatar');
      this.Storage.Remove('AbaloneElo');
      this.Storage.Remove('AbaloneStats');
      this.Storage.Remove('AbaloneFriends');
      this.Storage.Remove('AbaloneFriendReqs');
      this.Storage.Remove('AbaloneGroups');
      this.Storage.Remove('AbaloneDms');
      this.Storage.Remove('AbaloneGroupMsgs');
      this.Storage.Remove('AbaloneUnreadDms');
      this.Storage.Remove('AbaloneUnreadGroupMsgs');
      this.Storage.Remove('AbaloneHistory');

      this.DirectMessages = {};
      this.GroupMessages = {};
      if (this.Media && typeof this.Media.SaveChatThread === 'function') {
        for (const PeerId of OldDms) {
          await this.Media.SaveChatThread(`dm:${PeerId}`, []);
        }
        for (const GroupId of OldGroups) {
          await this.Media.SaveChatThread(`group:${GroupId}`, []);
        }
      }
      this.ReloadFromStorage();
    }

    SaveProfile(Username, Avatar) {
      if (Username !== undefined) {
        this.Username = Username;
        this.Storage.Set('AbaloneUsername', Username);
      }
      if (Avatar !== undefined) {
        this.Avatar = Avatar;
        this.Storage.Set('AbaloneAvatar', Avatar);
      }
    }

    GetUserPayload() {
      return {
        UserId: this.UserId,
        DeviceId: this.DeviceId,
        Tag: this.Tag,
        Username: this.Username,
        Avatar: this.Avatar,
        Elo: this.Elo
      };
    }

    AddFriend(User) {
      if (!User || !User.UserId || User.UserId === this.UserId) return;
      const Index = this.Friends.findIndex((F) => F.UserId === User.UserId);
      const Entry = {
        UserId: User.UserId,
        Username: User.Username,
        Tag: User.Tag || ComputeUserTag(User.UserId),
        Avatar: User.Avatar || 'preset:0',
        Elo: User.Elo || 1000,
        Status: User.Status || 'online',
        RoomCode: User.Status === 'in_game' ? (User.RoomCode || null) : null
      };
      if (Index === -1) this.Friends.unshift(Entry);
      else this.Friends[Index] = { ...this.Friends[Index], ...Entry };
      this.SaveFriends();
    }

    IsFriend(UserId) {
      return this.Friends.some((F) => F.UserId === UserId);
    }

    RemoveFriend(UserId) {
      this.Friends = this.Friends.filter((F) => F.UserId !== UserId);
      this.SaveFriends();
      this.ClearUnreadDm(UserId);
    }

    SaveFriends() {
      this.Storage.SetJson('AbaloneFriends', this.Friends);
    }

    AddFriendRequest(FromUser) {
      if (!FromUser || !FromUser.UserId) return;
      if (this.Friends.some((F) => F.UserId === FromUser.UserId)) return;
      if (this.FriendRequests.some((R) => R.UserId === FromUser.UserId)) return;
      this.FriendRequests.unshift(FromUser);
      this.Storage.SetJson('AbaloneFriendReqs', this.FriendRequests);
    }

    RemoveFriendRequest(UserId) {
      this.FriendRequests = this.FriendRequests.filter((R) => R.UserId !== UserId);
      this.Storage.SetJson('AbaloneFriendReqs', this.FriendRequests);
    }

    UpdateFriendStatus(Data) {
      const Friend = this.Friends.find((Item) => Item.UserId === Data.UserId);
      if (Friend) {
        if (Data.Username) Friend.Username = Data.Username;
        if (Data.Tag) Friend.Tag = Data.Tag;
        if (Data.Avatar) Friend.Avatar = Data.Avatar;
        if (Data.Elo) Friend.Elo = Data.Elo;
        if (Data.Status) {
          Friend.Status = Data.Status;
          Friend.RoomCode = Data.Status === 'in_game' ? (Data.RoomCode || null) : null;
        }
        this.SaveFriends();
      }

      const Request = this.FriendRequests.find((Item) => Item.UserId === Data.UserId);
      if (Request) {
        if (Data.Username) Request.Username = Data.Username;
        if (Data.Tag) Request.Tag = Data.Tag;
        if (Data.Avatar) Request.Avatar = Data.Avatar;
        if (Data.Elo) Request.Elo = Data.Elo;
        this.Storage.SetJson('AbaloneFriendReqs', this.FriendRequests);
      }

      let GroupChanged = false;
      this.Groups.forEach((Group) => {
        const Member = Array.isArray(Group.Members) && Group.Members.find((M) => M.UserId === Data.UserId);
        if (Member) {
          if (Data.Username) Member.Username = Data.Username;
          if (Data.Tag) Member.Tag = Data.Tag;
          if (Data.Avatar) Member.Avatar = Data.Avatar;
          if (Data.Elo) Member.Elo = Data.Elo;
          if (Data.Status) {
            Member.Status = Data.Status;
            Member.RoomCode = Data.Status === 'in_game' ? (Data.RoomCode || null) : null;
          }
          GroupChanged = true;
        }
      });
      if (GroupChanged) {
        this.Storage.SetJson('AbaloneGroups', this.Groups);
      }
    }

    GetUserStatus(UserId) {
      if (!UserId) return 'offline';
      const Friend = this.Friends.find((F) => F.UserId === UserId);
      if (Friend && Friend.Status) return Friend.Status;
      for (const Group of this.Groups) {
        if (!Array.isArray(Group.Members)) continue;
        const Member = Group.Members.find((M) => M.UserId === UserId);
        if (Member && Member.Status) return Member.Status;
      }
      return 'offline';
    }

    UpsertGroup(Group) {
      if (!Group || !Group.GroupId) return;
      const Index = this.Groups.findIndex((G) => G.GroupId === Group.GroupId);
      let NextGroup = Group;
      if (Index !== -1 && Array.isArray(Group.Members)) {
        const PrevMembers = Array.isArray(this.Groups[Index].Members) ? this.Groups[Index].Members : [];
        const PrevById = new Map(PrevMembers.map((M) => [M.UserId, M]));
        NextGroup = {
          ...Group,
          Members: Group.Members.map((M) => {
            const Prev = PrevById.get(M.UserId);
            return Prev && Prev.Status
              ? { ...M, Status: Prev.Status, RoomCode: Prev.RoomCode || null }
              : M;
          })
        };
      }
      if (Index === -1) this.Groups.unshift(NextGroup);
      else this.Groups[Index] = NextGroup;
      this.Storage.SetJson('AbaloneGroups', this.Groups);
    }

    DeleteGroup(GroupId) {
      this.Groups = this.Groups.filter((G) => G.GroupId !== GroupId);
      this.Storage.SetJson('AbaloneGroups', this.Groups);
      this.ClearUnreadGroup(GroupId);
    }

    GetGroup(GroupId) {
      return this.Groups.find((G) => G.GroupId === GroupId) || null;
    }

    AppendGroupMessage(GroupId, Msg) {
      if (!GroupId || !Msg) return false;
      if (!this.GroupMessages[GroupId]) this.GroupMessages[GroupId] = [];
      if (Msg.MsgId && this.GroupMessages[GroupId].some((Item) => Item.MsgId === Msg.MsgId)) {
        return false;
      }
      this.GroupMessages[GroupId].push(Msg);
      if (this.Media && typeof this.Media.SaveChatThread === 'function') {
        this.Media.SaveChatThread(`group:${GroupId}`, this.GroupMessages[GroupId]);
      }
      this.PersistMessagesMap('AbaloneGroupMsgs', this.GroupMessages);
      return true;
    }

    IncrementUnreadGroup(GroupId) {
      this.UnreadGroupMsgs[GroupId] = (this.UnreadGroupMsgs[GroupId] || 0) + 1;
      this.Storage.SetJson('AbaloneUnreadGroupMsgs', this.UnreadGroupMsgs);
    }

    ClearUnreadGroup(GroupId) {
      if (this.UnreadGroupMsgs[GroupId]) {
        delete this.UnreadGroupMsgs[GroupId];
        this.Storage.SetJson('AbaloneUnreadGroupMsgs', this.UnreadGroupMsgs);
      }
    }

    MarkDirectMessagesDelivered(PeerId, MsgIds = []) {
      if (!PeerId || !Array.isArray(MsgIds) || MsgIds.length === 0 || !this.DirectMessages[PeerId]) {
        return false;
      }
      const IdSet = new Set(MsgIds);
      let Changed = false;
      this.DirectMessages[PeerId].forEach((Msg) => {
        if (Msg.FromMe && Msg.Status === 'queued' && Msg.MsgId && IdSet.has(Msg.MsgId)) {
          Msg.Status = 'sent';
          Changed = true;
        }
      });
      if (Changed) {
        if (this.Media && typeof this.Media.SaveChatThread === 'function') {
          this.Media.SaveChatThread(`dm:${PeerId}`, this.DirectMessages[PeerId]);
        }
        this.PersistMessagesMap('AbaloneDms', this.DirectMessages);
      }
      return Changed;
    }

    AppendDirectMessage(PeerId, FromMe, Text, Timestamp = Date.now(), Status = 'sent', MsgId = null, ImageId = null, AudioId = null, AudioDuration = 0) {
      if (!this.DirectMessages[PeerId]) this.DirectMessages[PeerId] = [];
      if (MsgId && this.DirectMessages[PeerId].some((Item) => Item.MsgId === MsgId)) {
        return false;
      }
      this.DirectMessages[PeerId].push({ MsgId, FromMe, Text, ImageId, AudioId, AudioDuration, Timestamp, Status });
      if (this.Media && typeof this.Media.SaveChatThread === 'function') {
        this.Media.SaveChatThread(`dm:${PeerId}`, this.DirectMessages[PeerId]);
      }
      this.PersistMessagesMap('AbaloneDms', this.DirectMessages);
      return true;
    }

    GetSortedThreads() {
      return [...this.Friends].sort((A, B) => {
        const ListA = this.DirectMessages[A.UserId] || [];
        const ListB = this.DirectMessages[B.UserId] || [];
        const LastA = ListA.length ? ListA[ListA.length - 1].Timestamp : 0;
        const LastB = ListB.length ? ListB[ListB.length - 1].Timestamp : 0;
        if (LastA !== LastB) return LastB - LastA;
        const StatusScore = (S) => (S === 'online' ? 0 : (S === 'in_game' ? 1 : 2));
        return StatusScore(A.Status) - StatusScore(B.Status);
      });
    }

    IncrementUnreadDm(PeerId) {
      this.UnreadDms[PeerId] = (this.UnreadDms[PeerId] || 0) + 1;
      this.Storage.SetJson('AbaloneUnreadDms', this.UnreadDms);
    }

    ClearUnreadDm(PeerId) {
      if (this.UnreadDms[PeerId]) {
        delete this.UnreadDms[PeerId];
        this.Storage.SetJson('AbaloneUnreadDms', this.UnreadDms);
      }
    }

    GetTotalUnreadDms() {
      const DmSum = Object.values(this.UnreadDms).reduce((Acc, Val) => Acc + Val, 0);
      const GroupSum = Object.values(this.UnreadGroupMsgs).reduce((Acc, Val) => Acc + Val, 0);
      return DmSum + GroupSum;
    }

    RecordMatch(Entry) {
      this.Stats.Played += 1;
      let EloDelta = 0;
      if (Entry.IsRanked) {
        if (Entry.Result === 'win') EloDelta = 12;
        else if (Entry.Result === 'loss') EloDelta = -10;
        else EloDelta = 1;
        this.Elo = Math.max(100, this.Elo + EloDelta);
        this.Storage.Set('AbaloneElo', this.Elo);
      }
      if (Entry.Result === 'win') this.Stats.Won += 1;
      this.Storage.SetJson('AbaloneStats', this.Stats);

      this.MatchHistory.unshift({
        Id: 'm_' + Date.now(),
        Opponent: Entry.Opponent,
        OpponentAvatar: Entry.OpponentAvatar || 'preset:1',
        BotDifficulty: Entry.BotDifficulty || null,
        ModeKey: Entry.ModeKey || 'ModeLocal',
        TimeControl: Entry.TimeControl || 0,
        Layout: Entry.Layout || 'classic',
        Result: Entry.Result,
        EloDelta,
        MoveCount: Entry.MoveCount || 0,
        MyColor: Entry.MyColor || 1,
        History: Entry.History || [],
        Snapshots: Entry.Snapshots || [],
        DateLabel: new Date().toLocaleString(undefined, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
      });
      if (this.MatchHistory.length > 25) this.MatchHistory.pop();
      this.Storage.SetJson('AbaloneHistory', this.MatchHistory);
    }
  }

  Root.AbaloneSocial = {
    PresetColors,
    BotProfiles,
    SocialStore,
    ComputeUserTag,
    EscapeHtml,
    GetBotName,
    RenderAvatarHtml,
    RenderBotAvatarHtml,
    RenderGroupAvatarHtml,
    ResizeImageFile
  };
})(typeof self !== 'undefined' ? self : this);
