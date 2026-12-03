'use strict';

const Constants = require('../Domain/Constants');

class SocketController {
  constructor(Io, RoomSvc, SocialSvc, MatchmakingSvc, RoomRepo, UserRepo, Limiter, GroupRepo = null) {
    this.Io = Io;
    this.Rooms = RoomSvc;
    this.Social = SocialSvc;
    this.Matchmaking = MatchmakingSvc;
    this.RoomRepo = RoomRepo;
    this.UserRepo = UserRepo;
    this.Limiter = Limiter;
    this.GroupRepo = GroupRepo;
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

  Attach() {
    this.Io.on('connection', (Socket) => {
      this.BroadcastStats();

      Socket.on('PingCheck', (Timestamp, Callback) => {
        if (typeof Callback === 'function') Callback({ Timestamp, ServerNow: Date.now() });
      });

      Socket.on('RegisterUser', (Payload, Callback) => {
        const Result = this.Social.RegisterUser(Socket, Payload);
        if (Result && Result.Ok && Socket.data.UserId) {
          this.Rooms.SyncPlayerProfile(Socket.data.UserId);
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
        const HasImage = Boolean(Payload && Payload.Image);
        if (HasImage && !this.CheckRate(Socket, 'image', 3, 15000, Callback)) return;
        if (!this.CheckRate(Socket, 'chat', 8, 5000, Callback)) return;
        const ToUserId = Payload ? Payload.ToUserId : null;
        const Text = Payload ? Payload.Text : '';
        const Image = Payload ? Payload.Image : null;
        const Result = this.Social.SendDirectMessage(Socket.data.UserId, ToUserId, Text, Image);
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
        const HasImage = Boolean(Payload && Payload.Image);
        if (HasImage && !this.CheckRate(Socket, 'image', 3, 15000, Callback)) return;
        if (!this.CheckRate(Socket, 'chat', 8, 5000, Callback)) return;
        const GroupId = Payload ? Payload.GroupId : null;
        const Text = Payload ? Payload.Text : '';
        const Image = Payload ? Payload.Image : null;
        const GroupSnapshot = Payload ? Payload.GroupSnapshot : null;
        const Result = this.Social.SendGroupMessage(Socket.data.UserId, GroupId, Text, Image, GroupSnapshot);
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
        const HasImage = Boolean(Payload && Payload.Image);
        if (HasImage && !this.CheckRate(Socket, 'image', 3, 15000, Callback)) return;
        if (!this.CheckRate(Socket, 'chat', 8, 5000, Callback)) return;
        const Text = Payload ? Payload.Text : '';
        const Image = Payload ? Payload.Image : null;
        const Result = this.Rooms.SendRoomChat(Socket, Text, Image);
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
    }, Constants.RoomPruneIntervalMs);
  }
}

module.exports = SocketController;
