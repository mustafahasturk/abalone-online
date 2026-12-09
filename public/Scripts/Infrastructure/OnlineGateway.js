(function (Root) {
  'use strict';

  const Engine = Root.AbaloneEngine;

  class OnlineGateway {
    constructor(Storage, Callbacks = {}) {
      this.Storage = Storage;
      this.Callbacks = Callbacks;
      this.Mode = null;
      this.Socket = null;
      this.Peer = null;
      this.Conn = null;
      this.P2pRoom = null;
      this.ServerUrl = this.Storage.Get('AbaloneServerUrl', '');
      this.SessionKey = 'AbaloneOnlineSession';
      this.UserProvider = null;
      this.PingTimer = null;
      this.VapidPublicKey = null;
      this.BindBrowserNetworkEvents();
    }

    BindBrowserNetworkEvents() {
      Root.addEventListener('offline', () => {
        if (this.Mode === 'socket') {
          this.EmitCallback('OnConnectionStatus', false, null, 0);
        }
      });

      Root.addEventListener('online', () => {
        if (this.Mode !== 'socket' || !this.Socket) return;
        if (!this.Socket.connected) this.Socket.connect();
        else this.MeasurePing();
      });

      const SyncBackgroundState = () => {
        if (this.Mode === 'socket' && this.Socket && this.Socket.connected) {
          this.Socket.emit('SetAppBackground', { Backgrounded: Boolean(document.hidden) });
        }
      };

      document.addEventListener('visibilitychange', () => {
        SyncBackgroundState();
        if (document.hidden || this.Mode !== 'socket' || !this.Socket) return;
        if (!this.Socket.connected) this.Socket.connect();
        else this.MeasurePing();
      });

      Root.addEventListener('pagehide', () => {
        if (this.Mode === 'socket' && this.Socket && this.Socket.connected) {
          this.Socket.emit('SetAppBackground', { Backgrounded: true });
        }
      });
    }

    SetUserProvider(Fn) {
      this.UserProvider = Fn;
    }

    GetEffectiveServerUrl() {
      if (this.ServerUrl) return this.ServerUrl.replace(/\/+$/, '');
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        if (!location.hostname.endsWith('github.io')) return location.origin;
      }
      return '';
    }

    async DetectBackend(IsRetry = false) {
      const Url = this.GetEffectiveServerUrl();
      if (!Url) {
        this.Mode = 'p2p';
        this.EmitCallback('OnModeChange', 'p2p');
        return 'p2p';
      }

      if (!IsRetry) {
        this.EmitCallback('OnModeChange', 'waking');
      }

      try {
        await this.LoadScript(`${Url}/socket.io/socket.io.js`, () => typeof Root.io !== 'undefined', 25000);
        this.ConnectSocket(Url);
        this.Mode = 'socket';
        this.EmitCallback('OnModeChange', 'socket');
        return 'socket';
      } catch (_) {
        if (!IsRetry && !location.hostname.endsWith('github.io')) {
          setTimeout(() => {
            if (this.Mode !== 'socket') this.DetectBackend(true);
          }, 5000);
        }
        this.Mode = 'p2p';
        this.EmitCallback('OnModeChange', 'p2p');
        return 'p2p';
      }
    }

    LoadScript(Src, IsLoaded, TimeoutMs) {
      return new Promise((Resolve, Reject) => {
        if (IsLoaded()) return Resolve();
        const Script = document.createElement('script');
        Script.src = Src;
        Script.async = true;
        const Timer = setTimeout(() => Reject(new Error('Script timeout')), TimeoutMs);
        Script.onload = () => { clearTimeout(Timer); Resolve(); };
        Script.onerror = () => { clearTimeout(Timer); Reject(new Error('Script error')); };
        document.head.appendChild(Script);
      });
    }

    EmitCallback(Name, ...Args) {
      if (typeof this.Callbacks[Name] === 'function') {
        this.Callbacks[Name](...Args);
      }
    }

    ConnectSocket(Url) {
      if (this.Socket) this.Socket.disconnect();
      this.Socket = Root.io(Url, {
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 800,
        reconnectionDelayMax: 3000,
        timeout: 12000
      });

      this.Socket.on('connect', () => {
        if (this.UserProvider) {
          const Profile = this.UserProvider();
          if (Profile && Profile.Username) {
            this.RegisterUser(Profile, () => this.EmitCallback('OnRegistered'));
          }
        }

        this.EmitCallback('OnConnectionStatus', true, 10, 0);
        this.MeasurePing();

        const Saved = this.LoadSession();
        if (Saved && Saved.Code && Saved.Token) {
          this.Socket.emit('ReconnectRoom', Saved, (Res) => {
            if (Res && Res.Ok && Res.Room) {
              if (Res.Room.State && Res.Room.State.Winner) {
                this.ClearSession();
              } else {
                this.EmitCallback('OnRoomUpdate', Res.Room, true);
              }
            } else {
              this.ClearSession();
            }
          });
        }
      });

      this.Socket.on('disconnect', () => {
        clearTimeout(this.PingTimer);
        this.EmitCallback('OnConnectionStatus', false, null, 0);
      });
      this.Socket.on('connect_error', () => {
        this.EmitCallback('OnConnectionStatus', false, null, 0);
      });
      this.Socket.on('ServerStats', (Stats) => this.EmitCallback('OnServerStats', Stats));
      this.Socket.on('RoomUpdated', (Room) => {
        if (Room && Room.State && Room.State.Winner) {
          this.ClearSession();
        }
        this.EmitCallback('OnRoomUpdate', Room, false);
      });
      this.Socket.on('MatchFound', ({ Token, Room }) => {
        this.SaveSession(Room.Code, Token);
        this.EmitCallback('OnRoomUpdate', Room, false);
      });
      this.Socket.on('ChatMessageReceived', (Msg) => this.EmitCallback('OnChatMessage', Msg));
      this.Socket.on('RematchIncoming', (Data) => this.EmitCallback('OnRematchIncoming', Data));
      this.Socket.on('RematchDeclined', (Data) => this.EmitCallback('OnRematchDeclined', Data));
      this.Socket.on('FriendRequestReceived', (Data) => this.EmitCallback('OnFriendRequest', Data));
      this.Socket.on('FriendRequestAccepted', (Data) => this.EmitCallback('OnFriendAccepted', Data));
      this.Socket.on('FriendRemoved', (Data) => this.EmitCallback('OnFriendRemoved', Data));
      this.Socket.on('FriendStatusChanged', (Data) => this.EmitCallback('OnFriendStatus', Data));
      this.Socket.on('DirectMessageReceived', (Data) => this.EmitCallback('OnDirectMessage', Data));
      this.Socket.on('DirectMessagesDelivered', (Data) => this.EmitCallback('OnDirectMessagesDelivered', Data));
      this.Socket.on('GroupSynced', (Data) => this.EmitCallback('OnGroupSynced', Data));
      this.Socket.on('GroupDeleted', (Data) => this.EmitCallback('OnGroupDeleted', Data));
      this.Socket.on('GroupMessageReceived', (Data) => this.EmitCallback('OnGroupMessage', Data));
      this.Socket.on('ChallengeReceived', (Data) => this.EmitCallback('OnChallengeIncoming', Data));
      this.Socket.on('ChallengeDeclined', (Data) => this.EmitCallback('OnChallengeDeclined', Data));
      this.Socket.on('AccountTransferredOut', (Data) => this.EmitCallback('OnAccountTransferredOut', Data));
    }

    MeasurePing() {
      if (this.Mode !== 'socket' || !this.Socket || !this.Socket.connected) {
        if (this.Mode === 'socket') this.EmitCallback('OnConnectionStatus', false, null, 0);
        return;
      }

      clearTimeout(this.PingTimer);
      const Start = performance.now();
      let Settled = false;

      this.PingTimer = setTimeout(() => {
        if (Settled) return;
        Settled = true;
        this.EmitCallback('OnConnectionStatus', false, null, 0);
      }, 3500);

      this.Socket.emit('PingCheck', Start, (Res) => {
        if (Settled) return;
        Settled = true;
        clearTimeout(this.PingTimer);
        const SentAt = typeof Res === 'object' && Res !== null ? Res.Timestamp : Res;
        const ServerNow = typeof Res === 'object' && Res !== null ? Res.ServerNow : null;
        const Latency = Math.max(1, Math.round(performance.now() - (SentAt || Start)));
        const Offset = ServerNow ? (Date.now() - ServerNow) : 0;
        this.EmitCallback('OnConnectionStatus', true, Latency, Offset);
      });
    }

    HasSavedSession() {
      return Boolean(this.LoadSession());
    }

    SaveSession(Code, Token) {
      this.Storage.SetJson(this.SessionKey, { Code, Token, Timestamp: Date.now() });
    }

    LoadSession() {
      const Parsed = this.Storage.GetJson(this.SessionKey, null);
      if (!Parsed) return null;
      if (Parsed.Timestamp && Date.now() - Parsed.Timestamp > 30 * 60 * 1000) {
        this.Storage.Remove(this.SessionKey);
        return null;
      }
      return Parsed;
    }

    ClearSession() {
      this.Storage.Remove(this.SessionKey);
    }

    SetServerUrl(Url) {
      this.ServerUrl = (Url || '').trim();
      if (this.ServerUrl) this.Storage.Set('AbaloneServerUrl', this.ServerUrl);
      else this.Storage.Remove('AbaloneServerUrl');
      return this.DetectBackend();
    }

    EmitWithAck(Event, Payload, TimeoutMs = 5000) {
      if (this.Mode !== 'socket' || !this.Socket || !this.Socket.connected) {
        return Promise.resolve({ Ok: false, ErrorCode: 'UserOffline' });
      }
      return new Promise((Resolve) => {
        let Done = false;
        const Timer = setTimeout(() => {
          if (Done) return;
          Done = true;
          Resolve({ Ok: false, ErrorCode: 'UserOffline' });
        }, TimeoutMs);
        this.Socket.emit(Event, Payload, (Res) => {
          if (Done) return;
          Done = true;
          clearTimeout(Timer);
          Resolve(Res || { Ok: false });
        });
      });
    }

    RegisterUser(Profile, OnAck = null) {
      if (this.Mode === 'socket' && this.Socket && this.Socket.connected) {
        const Payload = {
          ...Profile,
          Backgrounded: typeof document !== 'undefined' ? Boolean(document.hidden) : false
        };
        this.Socket.emit('RegisterUser', Payload, (Res) => {
          if (Res && Res.Ok && Res.VapidPublicKey) {
            this.VapidPublicKey = Res.VapidPublicKey;
          } else if (Res && !Res.Ok && Res.ErrorCode === 'AccountMoved') {
            this.EmitCallback('OnAccountTransferredOut', { UserId: Profile.UserId });
          }
          if (typeof OnAck === 'function') OnAck(Res);
        });
      }
    }

    async FetchVapidPublicKey() {
      if (this.VapidPublicKey) return this.VapidPublicKey;
      const Res = await this.EmitWithAck('GetVapidPublicKey', {});
      if (Res && Res.Ok && Res.VapidPublicKey) {
        this.VapidPublicKey = Res.VapidPublicKey;
      }
      return this.VapidPublicKey;
    }

    SavePushSubscription(Subscription, Locale, UserId = null) {
      if (!Subscription) return Promise.resolve({ Ok: false });
      return this.EmitWithAck('SavePushSubscription', { Subscription, Locale, UserId });
    }

    RemovePushSubscription(Endpoint) {
      if (!Endpoint) return Promise.resolve({ Ok: false });
      return this.EmitWithAck('RemovePushSubscription', { Endpoint });
    }

    CreateTransferCode(Bundle, DeviceId = null) {
      return this.EmitWithAck('CreateTransferCode', { Bundle, DeviceId }, 10000);
    }

    ClaimTransferCode(Code, DeviceId = null) {
      return this.EmitWithAck('ClaimTransferCode', { Code, DeviceId }, 10000);
    }

    GetActiveUsers() {
      return this.EmitWithAck('GetActiveUsers', {});
    }

    SearchUsers(Query) {
      return this.EmitWithAck('SearchUsers', { Query });
    }

    GetUsersStatus(UserIds) {
      if (!UserIds || UserIds.length === 0) return Promise.resolve({ Ok: true, Statuses: {} });
      return this.EmitWithAck('GetUsersStatus', { UserIds });
    }

    GetUserPreview(UserId) {
      if (!UserId) return Promise.resolve({ Ok: false, ErrorCode: 'InvalidUser' });
      return this.EmitWithAck('GetUserPreview', { UserId });
    }

    SendFriendRequest(ToUserId) {
      return this.EmitWithAck('SendFriendRequest', { ToUserId });
    }

    RespondFriendRequest(ToUserId, Accept) {
      return this.EmitWithAck('RespondFriendRequest', { ToUserId, Accept });
    }

    RemoveFriend(TargetUserId) {
      return this.EmitWithAck('RemoveFriend', { TargetUserId });
    }

    SendDirectMessage(ToUserId, Text, Image = null, Audio = null, AudioDuration = 0) {
      const TimeoutMs = (Image || Audio) ? 15000 : 5000;
      return this.EmitWithAck('SendDirectMessage', { ToUserId, Text, Image, Audio, AudioDuration }, TimeoutMs);
    }

    CreateGroup(Name, MemberIds, MemberHints = {}, Avatar = '') {
      return this.EmitWithAck('CreateGroup', { Name, MemberIds, MemberHints, Avatar });
    }

    UpdateGroup(GroupId, Name, Avatar, GroupSnapshot = null) {
      return this.EmitWithAck('UpdateGroup', { GroupId, Name, Avatar, GroupSnapshot });
    }

    AddGroupMember(GroupId, TargetUserId, GroupSnapshot = null, TargetHint = null) {
      return this.EmitWithAck('AddGroupMember', { GroupId, TargetUserId, GroupSnapshot, TargetHint });
    }

    LeaveGroup(GroupId, GroupSnapshot = null) {
      return this.EmitWithAck('LeaveGroup', { GroupId, GroupSnapshot });
    }

    SendGroupMessage(GroupId, Text, Image = null, GroupSnapshot = null, Audio = null, AudioDuration = 0) {
      const TimeoutMs = (Image || Audio) ? 15000 : 5000;
      return this.EmitWithAck('SendGroupMessage', { GroupId, Text, Image, GroupSnapshot, Audio, AudioDuration }, TimeoutMs);
    }

    SendChallenge(ToUserId, Layout, TimeControl) {
      return this.EmitWithAck('SendChallenge', { ToUserId, Layout, TimeControl });
    }

    RespondChallenge(FromUserId, Accept, Layout, TimeControl) {
      if (this.Mode === 'socket' && this.Socket) {
        this.Socket.emit('RespondChallenge', { FromUserId, Accept, Layout, TimeControl });
      }
    }

    async CreateRoom(Profile, Layout = 'classic', TimeControl = 0) {
      if (!this.Mode) await this.DetectBackend();
      if (this.Mode === 'socket' && this.Socket) {
        const Res = await this.EmitWithAck('CreateRoom', { ...Profile, Layout, TimeControl });
        if (Res.Ok) this.SaveSession(Res.Room.Code, Res.Token);
        return Res;
      }
      return this.CreateP2pRoom(Profile.Username, Layout);
    }

    async JoinRoom(Code, Profile) {
      if (!this.Mode) await this.DetectBackend();
      if (this.Mode === 'socket' && this.Socket) {
        const Res = await this.EmitWithAck('JoinRoom', { ...Profile, Code });
        if (Res.Ok) this.SaveSession(Res.Room.Code, Res.Token);
        return Res;
      }
      return this.JoinP2pRoom(Code, Profile.Username);
    }

    SpectateRoom(Code = null, TargetUserId = null) {
      return this.EmitWithAck('SpectateRoom', { Code, TargetUserId });
    }

    async QuickMatch(Profile, Layout = 'classic', TimeControl = 0) {
      if (!this.Mode) await this.DetectBackend();
      if (this.Mode !== 'socket' || !this.Socket) {
        return { Ok: false, ErrorCode: 'UserOffline' };
      }
      const Res = await this.EmitWithAck('QuickMatch', { ...Profile, Layout, TimeControl });
      if (Res.Ok && Res.Status === 'matched') this.SaveSession(Res.Room.Code, Res.Token);
      return Res;
    }

    CancelMatch() {
      if (this.Mode === 'socket' && this.Socket) {
        this.Socket.emit('CancelMatch');
      }
    }

    MakeMove(Cells, DirIndex) {
      if (this.Mode === 'socket' && this.Socket) {
        return this.EmitWithAck('MakeMove', { Cells, DirIndex });
      }
      if (this.Mode === 'p2p' && this.P2pRoom && this.Conn && this.Conn.open) {
        if (this.P2pRoom.State.Turn !== this.P2pRoom.YourColor) {
          return Promise.resolve({ Ok: false, ErrorCode: 'NotYourTurn' });
        }
        const NextState = Engine.ApplyMove(this.P2pRoom.State, Cells, DirIndex);
        if (!NextState) return Promise.resolve({ Ok: false, ErrorCode: 'InvalidMove' });
        this.P2pRoom.State = NextState;
        this.Conn.send({ Type: 'StateSync', State: NextState });
        this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
        return Promise.resolve({ Ok: true });
      }
      return Promise.resolve({ Ok: false, ErrorCode: 'UserOffline' });
    }

    SendRoomChat(Text, Image = null) {
      const Clean = String(Text || '').trim().slice(0, 220);
      const SafeImage = typeof Image === 'string' && Image.startsWith('data:image/') ? Image : null;
      if (!Clean && !SafeImage) return Promise.resolve({ Ok: false, ErrorCode: 'EmptyMessage' });

      if (this.Mode === 'socket' && this.Socket) {
        return this.EmitWithAck('SendRoomChat', { Text: Clean, Image: SafeImage }, SafeImage ? 10000 : 5000);
      }
      if (this.Mode === 'p2p' && this.P2pRoom && this.Conn && this.Conn.open) {
        const MyColor = this.P2pRoom.YourColor;
        const Msg = {
          System: false,
          Color: MyColor,
          Username: this.P2pRoom.Players[MyColor] ? this.P2pRoom.Players[MyColor].Username : 'Player',
          Text: Clean,
          Image: SafeImage,
          Timestamp: Date.now()
        };
        this.Conn.send({ Type: 'Chat', Msg });
        this.EmitCallback('OnChatMessage', Msg);
        return Promise.resolve({ Ok: true });
      }
      return Promise.resolve({ Ok: false, ErrorCode: 'UserOffline' });
    }

    Resign() {
      if (this.Mode === 'socket' && this.Socket) {
        this.Socket.emit('Resign');
        return;
      }
      if (this.Mode === 'p2p' && this.P2pRoom && this.Conn && this.Conn.open) {
        this.P2pRoom.State.Winner = this.P2pRoom.YourColor === Engine.Black ? Engine.White : Engine.Black;
        this.P2pRoom.State.EndReason = 'resign';
        this.Conn.send({ Type: 'StateSync', State: this.P2pRoom.State });
        this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
      }
    }

    OfferDraw() {
      if (this.Mode === 'socket' && this.Socket) {
        this.Socket.emit('OfferDraw');
      }
    }

    RespondDraw(Accept) {
      if (this.Mode === 'socket' && this.Socket) {
        this.Socket.emit('RespondDraw', { Accept });
      }
    }

    RequestRematch(RoomCode = null) {
      if (this.Mode === 'socket' && this.Socket) {
        return this.EmitWithAck('RequestRematch', { RoomCode });
      }
      if (this.Mode === 'p2p' && this.P2pRoom && this.Conn && this.Conn.open) {
        this.P2pRoom.RematchOffer = this.P2pRoom.YourColor;
        this.Conn.send({ Type: 'RematchReq', Color: this.P2pRoom.YourColor });
        this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
        return Promise.resolve({ Ok: true });
      }
      return Promise.resolve({ Ok: false });
    }

    RespondRematch(Accept, RoomCode = null) {
      if (this.Mode === 'socket' && this.Socket) {
        this.Socket.emit('RespondRematch', { Accept, RoomCode });
        return;
      }
      if (this.Mode === 'p2p' && this.P2pRoom && this.Conn && this.Conn.open) {
        this.Conn.send({ Type: 'RematchRes', Accept });
        if (Accept) this.ApplyP2pRematchReset();
        else this.P2pRoom.RematchOffer = null;
        this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
      }
    }

    LeaveRoom() {
      this.ClearSession();
      if (this.Mode === 'socket' && this.Socket) {
        this.Socket.emit('LeaveRoom');
      }
      if (this.Conn) { try { this.Conn.close(); } catch (_) {} this.Conn = null; }
      if (this.Peer) { try { this.Peer.destroy(); } catch (_) {} this.Peer = null; }
      this.P2pRoom = null;
    }

    GenerateP2pCode() {
      const Alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let Code = '';
      for (let Idx = 0; Idx < 6; Idx++) Code += Alphabet[Math.floor(Math.random() * Alphabet.length)];
      return Code;
    }

    CloneP2pRoom() {
      return JSON.parse(JSON.stringify(this.P2pRoom));
    }

    ApplyP2pRematchReset() {
      const Room = this.P2pRoom;
      if (!Room) return;
      const OldBlack = Room.Players[Engine.Black];
      const OldWhite = Room.Players[Engine.White];
      Room.Players[Engine.Black] = OldWhite;
      Room.Players[Engine.White] = OldBlack;
      Room.YourColor = Room.YourColor === Engine.Black ? Engine.White : Engine.Black;
      Room.State = Engine.CreateGameState(Room.Layout);
      Room.RematchOffer = null;
    }

    async CreateP2pRoom(Username, Layout) {
      try {
        await this.LoadScript('https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', () => typeof Root.Peer !== 'undefined', 8000);
      } catch (_) {
        return { Ok: false, ErrorCode: 'UserOffline' };
      }

      const Code = this.GenerateP2pCode();
      return new Promise((Resolve) => {
        if (this.Peer) try { this.Peer.destroy(); } catch (_) {}
        this.Peer = new Root.Peer(`abalone-game-${Code}`);

        this.Peer.on('open', () => {
          this.P2pRoom = {
            Code,
            Layout,
            TimeControl: 0,
            State: Engine.CreateGameState(Layout),
            Players: {
              [Engine.Black]: { Username: Username || 'Player', Avatar: 'preset:0', Elo: 1000, Connected: true },
              [Engine.White]: null
            },
            RematchOffer: null,
            YourColor: Engine.Black
          };
          this.EmitCallback('OnConnectionStatus', true, 30);
          Resolve({ Ok: true, Room: this.CloneP2pRoom() });
        });

        this.Peer.on('connection', (Conn) => {
          this.Conn = Conn;
          this.BindP2pConnection(Conn, true);
        });

        this.Peer.on('error', () => Resolve({ Ok: false, ErrorCode: 'RoomNotFound' }));
      });
    }

    async JoinP2pRoom(Code, Username) {
      try {
        await this.LoadScript('https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js', () => typeof Root.Peer !== 'undefined', 8000);
      } catch (_) {
        return { Ok: false, ErrorCode: 'UserOffline' };
      }

      const CleanCode = String(Code || '').trim().toUpperCase();
      return new Promise((Resolve) => {
        if (this.Peer) try { this.Peer.destroy(); } catch (_) {}
        this.Peer = new Root.Peer();

        let Settled = false;
        const Timer = setTimeout(() => {
          if (!Settled) { Settled = true; Resolve({ Ok: false, ErrorCode: 'RoomNotFound' }); }
        }, 9000);

        this.Peer.on('open', () => {
          const Conn = this.Peer.connect(`abalone-game-${CleanCode}`, { reliable: true });
          this.Conn = Conn;
          Conn.on('open', () => Conn.send({ Type: 'Hello', Username: Username || 'Player' }));
          Conn.on('data', (Msg) => {
            if (Msg.Type === 'Welcome' && !Settled) {
              Settled = true;
              clearTimeout(Timer);
              this.P2pRoom = Msg.Room;
              this.P2pRoom.YourColor = Engine.White;
              this.EmitCallback('OnConnectionStatus', true, 30);
              Resolve({ Ok: true, Room: this.CloneP2pRoom() });
            } else {
              this.HandleP2pMessage(Msg);
            }
          });
          Conn.on('close', () => {
            if (this.P2pRoom && this.P2pRoom.Players[Engine.Black]) {
              this.P2pRoom.Players[Engine.Black].Connected = false;
              this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
            }
          });
        });

        this.Peer.on('error', () => {
          if (!Settled) { Settled = true; clearTimeout(Timer); Resolve({ Ok: false, ErrorCode: 'RoomNotFound' }); }
        });
      });
    }

    BindP2pConnection(Conn, IsHost) {
      Conn.on('data', (Msg) => {
        if (IsHost && Msg.Type === 'Hello') {
          this.P2pRoom.Players[Engine.White] = { Username: Msg.Username || 'Guest', Avatar: 'preset:1', Elo: 1000, Connected: true };
          const GuestRoom = this.CloneP2pRoom();
          GuestRoom.YourColor = Engine.White;
          Conn.send({ Type: 'Welcome', Room: GuestRoom });
          this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
          return;
        }
        this.HandleP2pMessage(Msg);
      });
      Conn.on('close', () => {
        if (this.P2pRoom) {
          const OppColor = this.P2pRoom.YourColor === Engine.Black ? Engine.White : Engine.Black;
          if (this.P2pRoom.Players[OppColor]) this.P2pRoom.Players[OppColor].Connected = false;
          this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
        }
      });
    }

    HandleP2pMessage(Msg) {
      if (!this.P2pRoom) return;
      if (Msg.Type === 'StateSync') {
        this.P2pRoom.State = Msg.State;
        this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
      } else if (Msg.Type === 'RematchReq') {
        this.P2pRoom.RematchOffer = Msg.Color;
        this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
      } else if (Msg.Type === 'RematchRes') {
        if (Msg.Accept) this.ApplyP2pRematchReset();
        else this.P2pRoom.RematchOffer = null;
        this.EmitCallback('OnRoomUpdate', this.CloneP2pRoom());
      } else if (Msg.Type === 'Chat') {
        this.EmitCallback('OnChatMessage', Msg.Msg);
      }
    }
  }

  Root.OnlineGateway = OnlineGateway;
})(typeof self !== 'undefined' ? self : this);
