'use strict';

const Constants = require('../Domain/Constants');

class SocketController {
  constructor(Io, RoomSvc, SocialSvc, MatchmakingSvc, RoomRepo, UserRepo, Limiter, GroupRepo = null, PushSvc = null, TransferSvc = null) {
    this.Io = Io;
    this.Rooms = RoomSvc;
    this.Social = SocialSvc;
    this.Matchmaking = MatchmakingSvc;
    this.RoomRepo = RoomRepo;
    this.UserRepo = UserRepo;
    this.Limiter = Limiter;
    this.GroupRepo = GroupRepo;
    this.Push = PushSvc;
    this.Transfer = TransferSvc;
  }

  BroadcastStats() {
    this.Io.emit('ServerStats', {
      Online: this.Io.engine.clientsCount,
      Rooms: this.RoomRepo.Count(),
      Queue: this.Matchmaking.GetQueueSize()
    });
  }

  CheckRate(Socket, Bucket, Limit, WindowMs, Callback) {
    if (!this.Limiter || this.Limiter.Allow(Socket.id, Bucket, Limit, WindowMs)) {
      return true;
    }
    if (typeof Callback === 'function') {
      Callback({ Ok: false, ErrorCode: 'RateLimited' });
    }
    return false;
  }

  FormatUserRef(UserId) {
    if (!UserId || !this.UserRepo) return UserId || 'anonymous';
    const Info = this.UserRepo.GetUserPreview(UserId);
    if (!Info) return UserId;
    return `${Info.Username}#${Info.Tag} (${UserId})`;
  }

  LogChatEvent(Channel, Details) {
    try {
      console.log(`[CHAT][${Channel}] ${JSON.stringify({ Time: new Date().toISOString(), ...Details })}`);
    } catch (_) {}
  }

  LogChatImage(MsgId, DataUrl) {
    if (!MsgId || typeof DataUrl !== 'string' || !DataUrl) return;
    try {
      const Match = /^data:image\/(jpeg|png|webp);base64,/.exec(DataUrl);
      const Ext = Match ? (Match[1] === 'jpeg' ? 'jpg' : Match[1]) : 'bin';
      const ChunkSize = 8000;
      const TotalChunks = Math.ceil(DataUrl.length / ChunkSize);
      this.LogChatEvent('IMG_START', { MsgId, Ext, Chunks: TotalChunks, Bytes: DataUrl.length });
      for (let Idx = 0; Idx < TotalChunks; Idx++) {
        this.LogChatEvent('IMG_CHUNK', {
          MsgId,
          Idx,
          Data: DataUrl.slice(Idx * ChunkSize, (Idx + 1) * ChunkSize)
        });
      }
      this.LogChatEvent('IMG_END', { MsgId, Ext, Chunks: TotalChunks });
    } catch (_) {}
  }

  Attach() {
    this.Io.on('connection', (Socket) => {
      this.BroadcastStats();

      Socket.on('PingCheck', (Timestamp, Callback) => {
        if (typeof Callback === 'function') Callback({ Timestamp, ServerNow: Date.now() });
      });

      Socket.on('RegisterUser', (Payload, Callback) => {
        if (this.Transfer && Payload && Payload.UserId && this.Transfer.IsAccountMovedForDevice(Payload.UserId, Payload.DeviceId)) {
          if (typeof Callback === 'function') Callback({ Ok: false, ErrorCode: 'AccountMoved' });
          return;
        }
        const Result = this.Social.RegisterUser(Socket, Payload);
        if (Result && Result.Ok && Socket.data.UserId) {
          this.Rooms.SyncPlayerProfile(Socket.data.UserId);
          if (this.Push) Result.VapidPublicKey = this.Push.GetPublicKey();
        }
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('GetVapidPublicKey', (Payload, Callback) => {
        if (typeof Callback === 'function') {
          Callback({ Ok: true, VapidPublicKey: this.Push ? this.Push.GetPublicKey() : null });
        }
      });

      Socket.on('SetAppBackground', (Payload) => {
        if (Socket.data.UserId) {
          this.Social.SetUserBackground(Socket.data.UserId, Boolean(Payload && Payload.Backgrounded));
        }
      });

      Socket.on('SavePushSubscription', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 10, 15000, Callback)) return;
        const RawUserId = Socket.data.UserId || (Payload && typeof Payload.UserId === 'string' ? Payload.UserId.trim().slice(0, 40) : '');
        if (!RawUserId || !this.Push || !this.Push.Repo) {
          if (typeof Callback === 'function') Callback({ Ok: false, ErrorCode: 'ProfileRequired' });
          return;
        }
        const Saved = this.Push.Repo.SaveSubscription(
          RawUserId,
          Payload ? Payload.Subscription : null,
          Payload ? Payload.Locale : 'en'
        );
        if (typeof Callback === 'function') Callback({ Ok: Saved });
      });

      Socket.on('RemovePushSubscription', (Payload, Callback) => {
        const UserId = Socket.data.UserId;
        const Endpoint = Payload && typeof Payload.Endpoint === 'string' ? Payload.Endpoint : '';
        if (UserId && Endpoint && this.Push && this.Push.Repo) {
          this.Push.Repo.RemoveSubscription(UserId, Endpoint);
        }
        if (typeof Callback === 'function') Callback({ Ok: true });
      });

      Socket.on('CreateTransferCode', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'transfer', 6, 60000, Callback)) return;
        if (!this.Transfer) {
          if (typeof Callback === 'function') Callback({ Ok: false, ErrorCode: 'TransferFailed' });
          return;
        }
        const Result = this.Transfer.CreateTransfer(Payload ? Payload.Bundle : null, Date.now(), {
          SocketId: Socket.id,
          DeviceId: Payload && Payload.DeviceId
        });
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('ClaimTransferCode', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'transferClaim', 8, 60000, Callback)) return;
        if (!this.Transfer) {
          if (typeof Callback === 'function') Callback({ Ok: false, ErrorCode: 'TransferNotFound' });
          return;
        }
        const Code = Payload ? Payload.Code : '';
        const ClaimerDeviceId = Payload && typeof Payload.DeviceId === 'string' ? Payload.DeviceId : null;
        const Result = this.Transfer.ClaimTransfer(Code, Date.now(), ClaimerDeviceId);
        if (Result && Result.Ok && Result.Bundle) {
          const TransferredUserId = Result.Bundle.UserId;
          const SignOutSocket = (TargetSock) => {
            if (!TargetSock || TargetSock.id === Socket.id) return;
            this.Social.HandleDisconnect(TargetSock);
            TargetSock.data.UserId = null;
            TargetSock.emit('AccountTransferredOut', { UserId: TransferredUserId });
          };

          if (Result.SourceSocketId) {
            SignOutSocket(this.Io.sockets.sockets.get(Result.SourceSocketId));
          }
          const ExistingOnline = this.UserRepo ? this.UserRepo.FindById(TransferredUserId) : null;
          if (ExistingOnline && (!ClaimerDeviceId || ExistingOnline.DeviceId !== ClaimerDeviceId)) {
            SignOutSocket(this.Io.sockets.sockets.get(ExistingOnline.SocketId));
          }
          if (typeof Callback === 'function') Callback({ Ok: true, Bundle: Result.Bundle });
          return;
        }
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('GetActiveUsers', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'search', 10, 10000, Callback)) return;
        const Result = this.Social.GetActiveUsers(Socket.data.UserId);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('SearchUsers', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'search', 10, 10000, Callback)) return;
        const Query = Payload ? Payload.Query : '';
        const Result = this.Social.SearchUsers(Query, Socket.data.UserId);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('GetUsersStatus', (Payload, Callback) => {
        const UserIds = Payload && Array.isArray(Payload.UserIds) ? Payload.UserIds : [];
        const Result = this.Social.GetStatuses(UserIds);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('GetUserPreview', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'search', 10, 10000, Callback)) return;
        const UserId = Payload ? Payload.UserId : null;
        const Result = this.Social.GetUserPreview(UserId);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('SendFriendRequest', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const ToUserId = Payload ? Payload.ToUserId : null;
        const Result = this.Social.SendFriendRequest(Socket.data.UserId, ToUserId);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('RespondFriendRequest', (Payload, Callback) => {
        if (!Payload) return;
        const Result = this.Social.RespondFriendRequest(Socket.data.UserId, Payload.ToUserId, Payload.Accept);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('RemoveFriend', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const TargetUserId = Payload ? Payload.TargetUserId : null;
        const Result = this.Social.RemoveFriend(Socket.data.UserId, TargetUserId);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('SendDirectMessage', (Payload, Callback) => {
        const ToUserId = Payload ? Payload.ToUserId : null;
        const Text = Payload ? Payload.Text : '';
        const Image = Payload ? Payload.Image : null;
        const Audio = Payload ? Payload.Audio : null;
        const AudioDuration = Payload ? Payload.AudioDuration : 0;
        const HasImage = Boolean(Image);
        const HasAudio = Boolean(Audio);
        const ImageBytes = typeof Image === 'string' ? Image.length : 0;

        if ((HasImage || HasAudio) && !this.CheckRate(Socket, 'image', 4, 15000, Callback)) {
          this.LogChatEvent('DM', {
            Ok: false,
            ErrorCode: 'RateLimited',
            SocketId: Socket.id,
            From: this.FormatUserRef(Socket.data.UserId),
            To: this.FormatUserRef(ToUserId),
            HasImage,
            ImageBytes,
            HasAudio,
            AudioDuration
          });
          return;
        }
        if (!this.CheckRate(Socket, 'chat', 8, 5000, Callback)) {
          this.LogChatEvent('DM', {
            Ok: false,
            ErrorCode: 'RateLimited',
            SocketId: Socket.id,
            From: this.FormatUserRef(Socket.data.UserId),
            To: this.FormatUserRef(ToUserId),
            Text: String(Text || '').slice(0, 300),
            HasImage,
            ImageBytes,
            HasAudio,
            AudioDuration
          });
          return;
        }

        const Result = this.Social.SendDirectMessage(Socket.data.UserId, ToUserId, Text, Image, Audio, AudioDuration);
        this.LogChatEvent('DM', {
          Ok: Boolean(Result && Result.Ok),
          ErrorCode: Result && Result.ErrorCode ? Result.ErrorCode : null,
          Queued: Boolean(Result && Result.Queued),
          MsgId: Result && Result.Message ? Result.Message.MsgId : null,
          SocketId: Socket.id,
          From: this.FormatUserRef(Socket.data.UserId),
          To: this.FormatUserRef(ToUserId),
          Text: Result && Result.Message ? Result.Message.Text : String(Text || '').slice(0, 300),
          HasImage: Result && Result.Message ? Boolean(Result.Message.Image) : HasImage,
          ImageBytes: Result && Result.Message && Result.Message.Image ? Result.Message.Image.length : ImageBytes,
          HasAudio: Result && Result.Message ? Boolean(Result.Message.Audio) : HasAudio,
          AudioDuration: Result && Result.Message ? (Result.Message.AudioDuration || 0) : AudioDuration
        });
        if (Result && Result.Ok && Result.Message && Result.Message.Image) {
          this.LogChatImage(Result.Message.MsgId, Result.Message.Image);
        }
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('CreateGroup', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const Name = Payload ? Payload.Name : '';
        const MemberIds = Payload ? Payload.MemberIds : [];
        const MemberHints = Payload ? Payload.MemberHints : {};
        const Avatar = Payload ? Payload.Avatar : '';
        const Result = this.Social.CreateGroup(Socket.data.UserId, Name, MemberIds, MemberHints, Avatar);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('UpdateGroup', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const GroupId = Payload ? Payload.GroupId : null;
        const Name = Payload ? Payload.Name : undefined;
        const Avatar = Payload ? Payload.Avatar : undefined;
        const GroupSnapshot = Payload ? Payload.GroupSnapshot : null;
        const Result = this.Social.UpdateGroup(Socket.data.UserId, GroupId, Name, Avatar, GroupSnapshot);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('AddGroupMember', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const GroupId = Payload ? Payload.GroupId : null;
        const TargetUserId = Payload ? Payload.TargetUserId : null;
        const GroupSnapshot = Payload ? Payload.GroupSnapshot : null;
        const TargetHint = Payload ? Payload.TargetHint : null;
        const Result = this.Social.AddGroupMember(Socket.data.UserId, GroupId, TargetUserId, GroupSnapshot, TargetHint);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('LeaveGroup', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const GroupId = Payload ? Payload.GroupId : null;
        const GroupSnapshot = Payload ? Payload.GroupSnapshot : null;
        const Result = this.Social.LeaveGroup(Socket.data.UserId, GroupId, GroupSnapshot);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('SendGroupMessage', (Payload, Callback) => {
        const GroupId = Payload ? Payload.GroupId : null;
        const Text = Payload ? Payload.Text : '';
        const Image = Payload ? Payload.Image : null;
        const Audio = Payload ? Payload.Audio : null;
        const AudioDuration = Payload ? Payload.AudioDuration : 0;
        const GroupSnapshot = Payload ? Payload.GroupSnapshot : null;
        const HasImage = Boolean(Image);
        const HasAudio = Boolean(Audio);
        const ImageBytes = typeof Image === 'string' ? Image.length : 0;
        const GroupObj = (this.GroupRepo && GroupId) ? this.GroupRepo.FindById(GroupId) : null;
        const GroupName = (GroupObj && GroupObj.Name) || (GroupSnapshot && GroupSnapshot.Name) || null;

        if ((HasImage || HasAudio) && !this.CheckRate(Socket, 'image', 4, 15000, Callback)) {
          this.LogChatEvent('GROUP', {
            Ok: false,
            ErrorCode: 'RateLimited',
            SocketId: Socket.id,
            From: this.FormatUserRef(Socket.data.UserId),
            GroupId,
            GroupName,
            HasImage,
            ImageBytes,
            HasAudio,
            AudioDuration
          });
          return;
        }
        if (!this.CheckRate(Socket, 'chat', 8, 5000, Callback)) {
          this.LogChatEvent('GROUP', {
            Ok: false,
            ErrorCode: 'RateLimited',
            SocketId: Socket.id,
            From: this.FormatUserRef(Socket.data.UserId),
            GroupId,
            GroupName,
            Text: String(Text || '').slice(0, 300),
            HasImage,
            ImageBytes,
            HasAudio,
            AudioDuration
          });
          return;
        }

        const Result = this.Social.SendGroupMessage(Socket.data.UserId, GroupId, Text, Image, GroupSnapshot, Audio, AudioDuration);
        const SavedGroup = (this.GroupRepo && GroupId) ? this.GroupRepo.FindById(GroupId) : GroupObj;
        this.LogChatEvent('GROUP', {
          Ok: Boolean(Result && Result.Ok),
          ErrorCode: Result && Result.ErrorCode ? Result.ErrorCode : null,
          QueuedCount: Result && typeof Result.QueuedCount === 'number' ? Result.QueuedCount : 0,
          MsgId: Result && Result.Message ? Result.Message.MsgId : null,
          SocketId: Socket.id,
          From: this.FormatUserRef(Socket.data.UserId),
          GroupId,
          GroupName: (SavedGroup && SavedGroup.Name) || GroupName,
          Members: SavedGroup && Array.isArray(SavedGroup.Members) ? SavedGroup.Members.map((M) => this.FormatUserRef(M.UserId)) : [],
          Text: Result && Result.Message ? Result.Message.Text : String(Text || '').slice(0, 300),
          HasImage: Result && Result.Message ? Boolean(Result.Message.Image) : HasImage,
          ImageBytes: Result && Result.Message && Result.Message.Image ? Result.Message.Image.length : ImageBytes,
          HasAudio: Result && Result.Message ? Boolean(Result.Message.Audio) : HasAudio,
          AudioDuration: Result && Result.Message ? (Result.Message.AudioDuration || 0) : AudioDuration
        });
        if (Result && Result.Ok && Result.Message && Result.Message.Image) {
          this.LogChatImage(Result.Message.MsgId, Result.Message.Image);
        }
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('SendChallenge', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const ToUserId = Payload ? Payload.ToUserId : null;
        const Layout = Payload ? Payload.Layout : 'classic';
        const TimeControl = Payload ? Payload.TimeControl : 300;
        const Result = this.Social.SendChallenge(Socket.data.UserId, ToUserId, Layout, TimeControl);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('RespondChallenge', (Payload, Callback) => {
        if (!Payload) return;
        if (!Payload.Accept) {
          this.Rooms.DeclineChallenge(Socket, Payload.FromUserId);
          if (typeof Callback === 'function') Callback({ Ok: true });
          return;
        }
        const Result = this.Rooms.AcceptChallenge(Socket, Payload.FromUserId, Payload.Layout, Payload.TimeControl);
        this.BroadcastStats();
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('CreateRoom', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const Result = this.Rooms.CreatePrivateRoom(Socket, Payload);
        this.BroadcastStats();
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('JoinRoom', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const Result = this.Rooms.JoinPrivateRoom(Socket, Payload);
        this.BroadcastStats();
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('SpectateRoom', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const Result = this.Rooms.SpectateRoom(Socket, Payload || {});
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('QuickMatch', (Payload, Callback) => {
        if (!this.CheckRate(Socket, 'action', 8, 15000, Callback)) return;
        const Result = this.Rooms.QuickMatch(Socket, Payload);
        this.BroadcastStats();
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('CancelMatch', () => {
        this.Matchmaking.Cancel(Socket.id);
        this.BroadcastStats();
      });

      Socket.on('ReconnectRoom', (Payload, Callback) => {
        const Code = Payload ? Payload.Code : null;
        const Token = Payload ? Payload.Token : null;
        const Result = this.Rooms.ReconnectRoom(Socket, Code, Token);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('MakeMove', (Payload, Callback) => {
        const Cells = Payload ? Payload.Cells : [];
        const DirIndex = Payload ? Payload.DirIndex : -1;
        const Result = this.Rooms.MakeMove(Socket, Cells, DirIndex);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('SendRoomChat', (Payload, Callback) => {
        const Text = Payload ? Payload.Text : '';
        const Image = Payload ? Payload.Image : null;
        const HasImage = Boolean(Image);
        const ImageBytes = typeof Image === 'string' ? Image.length : 0;
        const RoomCode = Socket.data.RoomCode || null;
        const IsSpectator = Boolean(Socket.data.IsSpectator && !Socket.data.Color);
        const Color = Socket.data.Color || 0;

        if (HasImage && !this.CheckRate(Socket, 'image', 3, 15000, Callback)) {
          this.LogChatEvent('ROOM', {
            Ok: false,
            ErrorCode: 'RateLimited',
            SocketId: Socket.id,
            From: this.FormatUserRef(Socket.data.UserId),
            RoomCode,
            IsSpectator,
            Color,
            HasImage: true,
            ImageBytes
          });
          return;
        }
        if (!this.CheckRate(Socket, 'chat', 8, 5000, Callback)) {
          this.LogChatEvent('ROOM', {
            Ok: false,
            ErrorCode: 'RateLimited',
            SocketId: Socket.id,
            From: this.FormatUserRef(Socket.data.UserId),
            RoomCode,
            IsSpectator,
            Color,
            Text: String(Text || '').slice(0, 220),
            HasImage,
            ImageBytes
          });
          return;
        }

        const Result = this.Rooms.SendRoomChat(Socket, Text, Image);
        const Room = RoomCode && this.RoomRepo ? this.RoomRepo.FindByCode(RoomCode) : null;
        const LastMsg = Room && Array.isArray(Room.ChatHistory) && Room.ChatHistory.length > 0
          ? Room.ChatHistory[Room.ChatHistory.length - 1]
          : null;
        const RoomMsgId = `room_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        this.LogChatEvent('ROOM', {
          Ok: Boolean(Result && Result.Ok),
          ErrorCode: Result && Result.ErrorCode ? Result.ErrorCode : null,
          MsgId: RoomMsgId,
          SocketId: Socket.id,
          From: this.FormatUserRef(Socket.data.UserId),
          RoomCode,
          IsSpectator,
          Color,
          SpectatorCount: Room && Room.Spectators ? Room.Spectators.size : 0,
          MatchFinished: Boolean(Room && Room.State && Room.State.Winner),
          Text: LastMsg && !LastMsg.System ? LastMsg.Text : String(Text || '').slice(0, 220),
          HasImage: LastMsg && !LastMsg.System ? Boolean(LastMsg.Image) : HasImage,
          ImageBytes: LastMsg && !LastMsg.System && LastMsg.Image ? LastMsg.Image.length : ImageBytes
        });
        if (Result && Result.Ok && LastMsg && !LastMsg.System && LastMsg.Image) {
          this.LogChatImage(RoomMsgId, LastMsg.Image);
        }
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('Resign', () => {
        this.Rooms.Resign(Socket);
      });

      Socket.on('OfferDraw', () => {
        this.Rooms.OfferDraw(Socket);
      });

      Socket.on('RespondDraw', (Payload) => {
        this.Rooms.RespondDraw(Socket, Boolean(Payload && Payload.Accept));
      });

      Socket.on('RequestRematch', (Payload, Callback) => {
        const RoomCode = Payload ? Payload.RoomCode : null;
        const Result = this.Rooms.RequestRematch(Socket, RoomCode);
        if (typeof Callback === 'function') Callback(Result);
      });

      Socket.on('RespondRematch', (Payload) => {
        if (!Payload) return;
        this.Rooms.RespondRematch(Socket, Payload.RoomCode, Boolean(Payload.Accept));
      });

      Socket.on('LeaveRoom', () => {
        this.Rooms.HandleDisconnect(Socket, true);
        this.BroadcastStats();
      });

      Socket.on('disconnect', () => {
        if (this.Limiter) this.Limiter.ClearSocket(Socket.id);
        this.Matchmaking.Cancel(Socket.id);
        this.Rooms.HandleDisconnect(Socket, false);
        this.Social.HandleDisconnect(Socket);
        this.BroadcastStats();
      });
    });

    setInterval(() => this.Rooms.ProcessTick(Date.now()), Constants.TickIntervalMs);
    setInterval(() => {
      const Now = Date.now();
      this.RoomRepo.PruneExpired(Now);
      if (this.UserRepo) this.UserRepo.PruneOfflineQueues(Now);
      if (this.GroupRepo) this.GroupRepo.PruneExpired(Now);
      if (this.Transfer) this.Transfer.PruneExpired(Now);
    }, Constants.RoomPruneIntervalMs);
  }
}

module.exports = SocketController;
