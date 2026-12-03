'use strict';

const crypto = require('crypto');
const Engine = require('../../../public/Scripts/Domain/AbaloneEngine');
const Constants = require('../Domain/Constants');
const Sanitizer = require('../Domain/Sanitizer');

class RoomService {
  constructor(RoomRepo, UserRepo, Matchmaking, SocialSvc, Emitter) {
    this.Rooms = RoomRepo;
    this.Users = UserRepo;
    this.Matchmaking = Matchmaking;
    this.Social = SocialSvc;
    this.Emit = Emitter;
  }

  GenerateToken() {
    return crypto.randomBytes(12).toString('hex');
  }

  BuildPlayer(Socket, Data = {}) {
    const UserId = typeof Data.UserId === 'string' ? Data.UserId.slice(0, 40) : Socket.data.UserId || null;
    const Registered = UserId ? this.Users.FindById(UserId) : null;
    return {
      SocketId: Socket.id,
      UserId,
      Token: this.GenerateToken(),
      Username: Sanitizer.SanitizeName(Data.Username || (Registered && Registered.Username)),
      Tag: (Registered && Registered.Tag) || Sanitizer.ComputeUserTag(UserId || Socket.id),
      Avatar: Sanitizer.SanitizeAvatar(Data.Avatar || (Registered && Registered.Avatar)),
      Elo: Number(Data.Elo) || (Registered && Registered.Elo) || 1000,
      Connected: true,
      DisconnectDeadline: null
    };
  }

  CreateRoomRecord(Code, Layout, TimeControl, BlackPlayer, WhitePlayer = null) {
    const State = Engine.CreateGameState(Layout);
    return {
      Code,
      Layout,
      TimeControl,
      Clocks: TimeControl > 0 ? { [Engine.Black]: TimeControl, [Engine.White]: TimeControl, LastTick: null } : null,
      State,
      Snapshots: [{ Board: State.Board, Captured: { ...State.Captured }, LastMove: null }],
      ChatHistory: [],
      Players: { [Engine.Black]: BlackPlayer, [Engine.White]: WhitePlayer },
      Spectators: new Map(),
      RematchOffer: null,
      DrawOffer: null,
      LastActivity: Date.now()
    };
  }

  GetLiveClocks(Room) {
    if (!Room.Clocks) return null;
    const Clocks = {
      [Engine.Black]: Room.Clocks[Engine.Black],
      [Engine.White]: Room.Clocks[Engine.White]
    };
    if (Room.Clocks.LastTick && !Room.State.Winner && Room.Players[Engine.Black] && Room.Players[Engine.White]) {
      const Elapsed = Math.floor((Date.now() - Room.Clocks.LastTick) / 1000);
      Clocks[Room.State.Turn] = Math.max(0, Clocks[Room.State.Turn] - Elapsed);
    }
    return Clocks;
  }

  ToPublicPlayer(Player) {
    if (!Player) return null;
    return {
      UserId: Player.UserId || null,
      Username: Player.Username,
      Tag: Player.Tag || null,
      Avatar: Player.Avatar || 'preset:0',
      Elo: Player.Elo || 1000,
      Connected: Player.Connected,
      DisconnectDeadline: Player.DisconnectDeadline || null
    };
  }

  ToPublicPayload(Room, ForColor = null) {
    const IsSpectatorView = ForColor === null;
    const ShowSpectatorChat = IsSpectatorView || Boolean(Room.State.Winner);
    return {
      Code: Room.Code,
      Layout: Room.Layout,
      TimeControl: Room.TimeControl,
      ServerNow: Date.now(),
      Clocks: this.GetLiveClocks(Room),
      State: Room.State,
      Snapshots: Room.Snapshots,
      ChatHistory: ShowSpectatorChat
        ? Room.ChatHistory
        : Room.ChatHistory.filter((Msg) => !Msg.IsSpectator),
      Players: {
        [Engine.Black]: this.ToPublicPlayer(Room.Players[Engine.Black]),
        [Engine.White]: this.ToPublicPlayer(Room.Players[Engine.White])
      },
      YourColor: ForColor,
      IsSpectator: IsSpectatorView,
      SpectatorCount: Room.Spectators ? Room.Spectators.size : 0,
      RematchOffer: Room.RematchOffer || null,
      DrawOffer: Room.DrawOffer || null
    };
  }

  PushSystemChat(Room, SystemCode, Params = {}) {
    const Msg = { System: true, SystemCode, Params, Timestamp: Date.now() };
    Room.ChatHistory.push(Msg);
    if (Room.ChatHistory.length > Constants.MaxChatHistory) Room.ChatHistory.shift();
    this.Emit.ToRoom(Room.Code, 'ChatMessageReceived', Msg);
  }

  EmitRoomUpdate(Room) {
    const BlackPlayer = Room.Players[Engine.Black];
    const WhitePlayer = Room.Players[Engine.White];
    if (BlackPlayer && BlackPlayer.SocketId) {
      this.Emit.ToSocket(BlackPlayer.SocketId, 'RoomUpdated', this.ToPublicPayload(Room, Engine.Black));
    }
    if (WhitePlayer && WhitePlayer.SocketId) {
      this.Emit.ToSocket(WhitePlayer.SocketId, 'RoomUpdated', this.ToPublicPayload(Room, Engine.White));
    }
    if (Room.Spectators && Room.Spectators.size > 0) {
      const SpectatorPayload = this.ToPublicPayload(Room, null);
      for (const Spec of Room.Spectators.values()) {
        if (Spec && Spec.SocketId) {
          this.Emit.ToSocket(Spec.SocketId, 'RoomUpdated', SpectatorPayload);
        }
      }
    }
  }

  SyncPlayerProfile(UserId) {
    const User = this.Users.FindById(UserId);
    if (!User) return;
    for (const Room of this.Rooms.GetAll()) {
      let Updated = false;
      for (const Color of [Engine.Black, Engine.White]) {
        const Player = Room.Players[Color];
        if (Player && Player.UserId === UserId) {
          Player.Username = User.Username;
          Player.Tag = User.Tag;
          Player.Avatar = User.Avatar;
          Player.Elo = User.Elo;
          Updated = true;
        }
      }
      if (Updated) {
        this.EmitRoomUpdate(Room);
      }
    }
  }

  BindSocketToRoom(Socket, Code, Color, Token) {
    if (!Socket) return;
    Socket.join(Code);
    Socket.data.RoomCode = Code;
    Socket.data.Color = Color;
    Socket.data.Token = Token;
    Socket.data.IsSpectator = false;
  }

  DetachSpectator(Socket) {
    if (!Socket || !Socket.data.IsSpectator || !Socket.data.RoomCode) return;
    const PrevRoom = this.Rooms.FindByCode(Socket.data.RoomCode);
    if (PrevRoom && PrevRoom.Spectators && PrevRoom.Spectators.delete(Socket.id)) {
      this.EmitRoomUpdate(PrevRoom);
    }
    Socket.leave(Socket.data.RoomCode);
    Socket.data.RoomCode = null;
    Socket.data.Color = null;
    Socket.data.IsSpectator = false;
  }

  SpectateRoom(Socket, Data = {}) {
    this.Matchmaking.Cancel(Socket.id);
    let Room = Data.Code ? this.Rooms.FindByCode(Data.Code) : null;
    if (!Room && Data.TargetUserId) {
      const TargetUser = this.Users.FindById(Data.TargetUserId);
      const TargetCode = TargetUser && TargetUser.Status === 'in_game' ? TargetUser.RoomCode : null;
      if (TargetCode) Room = this.Rooms.FindByCode(TargetCode);
    }
    if (!Room || (!Data.Code && Room.State && Room.State.Winner)) {
      return { Ok: false, ErrorCode: 'RoomNotFound' };
    }

    const CallerId = Socket.data.UserId || (typeof Data.UserId === 'string' ? Data.UserId.slice(0, 40) : null);
    const IsPlayerInRoom = [Engine.Black, Engine.White].some((Color) => {
      const P = Room.Players[Color];
      return Boolean(P && (P.SocketId === Socket.id || (CallerId && P.UserId === CallerId)));
    });
    if (IsPlayerInRoom) {
      return { Ok: false, ErrorCode: 'AlreadyPlayingWithFriend', RoomCode: Room.Code };
    }

    if (Socket.data.IsSpectator && Socket.data.RoomCode && Socket.data.RoomCode !== Room.Code) {
      this.DetachSpectator(Socket);
    }

    if (!Room.Spectators) Room.Spectators = new Map();
    if (!Room.Spectators.has(Socket.id) && Room.Spectators.size >= Constants.MaxSpectatorsPerRoom) {
      return { Ok: false, ErrorCode: 'RoomFull' };
    }

    const Registered = CallerId ? this.Users.FindById(CallerId) : null;
    Room.Spectators.set(Socket.id, {
      SocketId: Socket.id,
      UserId: CallerId,
      Username: Sanitizer.SanitizeName((Registered && Registered.Username) || Data.Username || 'Spectator'),
      Tag: (Registered && Registered.Tag) || Sanitizer.ComputeUserTag(CallerId || Socket.id),
      Avatar: Sanitizer.SanitizeAvatar((Registered && Registered.Avatar) || Data.Avatar)
    });

    Socket.join(Room.Code);
    Socket.data.RoomCode = Room.Code;
    Socket.data.Color = null;
    Socket.data.Token = null;
    Socket.data.IsSpectator = true;

    this.EmitRoomUpdate(Room);
    return { Ok: true, Room: this.ToPublicPayload(Room, null) };
  }

  CreatePrivateRoom(Socket, Data = {}) {
    this.Matchmaking.Cancel(Socket.id);
    const Code = this.Rooms.GenerateCode();
    const Layout = Sanitizer.ValidateLayout(Data.Layout);
    const TimeControl = Sanitizer.ValidateTimeControl(Data.TimeControl);
    const BlackPlayer = this.BuildPlayer(Socket, Data);

    const Room = this.CreateRoomRecord(Code, Layout, TimeControl, BlackPlayer);
    this.Rooms.Save(Room);

    this.BindSocketToRoom(Socket, Code, Engine.Black, BlackPlayer.Token);
    this.Social.SetUserStatus(BlackPlayer.UserId, 'in_game', Code);

    return { Ok: true, Token: BlackPlayer.Token, Room: this.ToPublicPayload(Room, Engine.Black) };
  }

  JoinPrivateRoom(Socket, Data = {}) {
    this.Matchmaking.Cancel(Socket.id);
    const Room = this.Rooms.FindByCode(Data.Code);
    if (!Room) return { Ok: false, ErrorCode: 'RoomNotFound' };
    if (Room.Players[Engine.White]) return { Ok: false, ErrorCode: 'RoomFull' };

    const WhitePlayer = this.BuildPlayer(Socket, Data);
    Room.Players[Engine.White] = WhitePlayer;
    Room.LastActivity = Date.now();
    if (Room.Clocks) Room.Clocks.LastTick = Date.now();

    this.BindSocketToRoom(Socket, Room.Code, Engine.White, WhitePlayer.Token);
    this.Social.SetUserStatus(WhitePlayer.UserId, 'in_game', Room.Code);
    this.PushSystemChat(Room, 'PlayerJoined', { Username: WhitePlayer.Username });

    const BlackPlayer = Room.Players[Engine.Black];
    if (BlackPlayer && BlackPlayer.SocketId) {
      this.Emit.ToSocket(BlackPlayer.SocketId, 'RoomUpdated', this.ToPublicPayload(Room, Engine.Black));
    }
    return { Ok: true, Token: WhitePlayer.Token, Room: this.ToPublicPayload(Room, Engine.White) };
  }

  QuickMatch(Socket, Data = {}) {
    const Layout = Sanitizer.ValidateLayout(Data.Layout);
    const TimeControl = Sanitizer.ValidateTimeControl(Data.TimeControl);
    const Player = this.BuildPlayer(Socket, Data);

    const Opponent = this.Matchmaking.EnqueueOrMatch(
      {
        SocketId: Socket.id,
        UserId: Player.UserId,
        Username: Player.Username,
        Tag: Player.Tag,
        Avatar: Player.Avatar,
        Elo: Player.Elo,
        Layout,
        TimeControl
      },
      (Sid) => this.Emit.IsSocketConnected(Sid)
    );

    if (!Opponent) {
      return { Ok: true, Status: 'waiting' };
    }

    const Code = this.Rooms.GenerateCode();
    const BlackPlayer = {
      SocketId: Opponent.SocketId,
      UserId: Opponent.UserId,
      Token: this.GenerateToken(),
      Username: Opponent.Username,
      Tag: Opponent.Tag || Sanitizer.ComputeUserTag(Opponent.UserId || Opponent.SocketId),
      Avatar: Opponent.Avatar,
      Elo: Opponent.Elo,
      Connected: true,
      DisconnectDeadline: null
    };

    const Room = this.CreateRoomRecord(Code, Opponent.Layout, TimeControl, BlackPlayer, Player);
    if (Room.Clocks) Room.Clocks.LastTick = Date.now();
    this.Rooms.Save(Room);

    const OppSocket = this.Emit.GetSocket(Opponent.SocketId);
    this.BindSocketToRoom(OppSocket, Code, Engine.Black, BlackPlayer.Token);
    this.BindSocketToRoom(Socket, Code, Engine.White, Player.Token);

    this.Social.SetUserStatus(BlackPlayer.UserId, 'in_game', Code);
    this.Social.SetUserStatus(Player.UserId, 'in_game', Code);
    this.PushSystemChat(Room, 'GameStarted');

    if (OppSocket) {
      OppSocket.emit('MatchFound', { Token: BlackPlayer.Token, Room: this.ToPublicPayload(Room, Engine.Black) });
    }
    return { Ok: true, Status: 'matched', Token: Player.Token, Room: this.ToPublicPayload(Room, Engine.White) };
  }

  AcceptChallenge(Socket, FromUserId, Layout, TimeControl) {
    const Me = this.Users.FindById(Socket.data.UserId);
    const Challenger = this.Users.FindById(FromUserId);
    if (!Me || !Challenger) return { Ok: false, ErrorCode: 'UserOffline' };

    const Code = this.Rooms.GenerateCode();
    const BlackPlayer = {
      SocketId: Challenger.SocketId,
      UserId: Challenger.UserId,
      Token: this.GenerateToken(),
      Username: Challenger.Username,
      Tag: Challenger.Tag,
      Avatar: Challenger.Avatar,
      Elo: Challenger.Elo,
      Connected: true,
      DisconnectDeadline: null
    };
    const WhitePlayer = {
      SocketId: Socket.id,
      UserId: Me.UserId,
      Token: this.GenerateToken(),
      Username: Me.Username,
      Tag: Me.Tag,
      Avatar: Me.Avatar,
      Elo: Me.Elo,
      Connected: true,
      DisconnectDeadline: null
    };

    const Room = this.CreateRoomRecord(
      Code,
      Sanitizer.ValidateLayout(Layout),
      Sanitizer.ValidateTimeControl(TimeControl),
      BlackPlayer,
      WhitePlayer
    );
    if (Room.Clocks) Room.Clocks.LastTick = Date.now();
    this.Rooms.Save(Room);

    const ChSocket = this.Emit.GetSocket(Challenger.SocketId);
    this.BindSocketToRoom(ChSocket, Code, Engine.Black, BlackPlayer.Token);
    this.BindSocketToRoom(Socket, Code, Engine.White, WhitePlayer.Token);

    this.Social.SetUserStatus(Challenger.UserId, 'in_game', Code);
    this.Social.SetUserStatus(Me.UserId, 'in_game', Code);
    this.PushSystemChat(Room, 'GameStarted');

    if (ChSocket) {
      ChSocket.emit('MatchFound', { Token: BlackPlayer.Token, Room: this.ToPublicPayload(Room, Engine.Black) });
    }
    Socket.emit('MatchFound', { Token: WhitePlayer.Token, Room: this.ToPublicPayload(Room, Engine.White) });
    return { Ok: true };
  }

  DeclineChallenge(Socket, FromUserId) {
    const Me = this.Users.FindById(Socket.data.UserId);
    const Challenger = this.Users.FindById(FromUserId);
    if (!Me || !Challenger) return;
    this.Emit.ToSocket(Challenger.SocketId, 'ChallengeDeclined', { Username: Me.Username });
  }

  ReconnectRoom(Socket, Code, Token) {
    const Room = this.Rooms.FindByCode(Code);
    if (!Room) return { Ok: false, ErrorCode: 'RoomExpired' };

    let Color = null;
    if (Room.Players[Engine.Black] && Room.Players[Engine.Black].Token === Token) Color = Engine.Black;
    else if (Room.Players[Engine.White] && Room.Players[Engine.White].Token === Token) Color = Engine.White;
    if (!Color) return { Ok: false, ErrorCode: 'InvalidSession' };

    const Player = Room.Players[Color];
    const WasDisconnected = !Player.Connected;
    Player.SocketId = Socket.id;
    Player.Connected = true;
    Player.DisconnectDeadline = null;
    Room.LastActivity = Date.now();

    this.BindSocketToRoom(Socket, Room.Code, Color, Token);
    if (Player.UserId) {
      Socket.data.UserId = Player.UserId;
      this.Social.SetUserStatus(Player.UserId, Room.State.Winner ? 'online' : 'in_game', Room.Code);
    }

    if (WasDisconnected && !Room.State.Winner) {
      this.PushSystemChat(Room, 'PlayerReconnected', { Username: Player.Username });
    }

    const OpponentColor = Color === Engine.Black ? Engine.White : Engine.Black;
    const Opponent = Room.Players[OpponentColor];
    if (Opponent && Opponent.SocketId) {
      this.Emit.ToSocket(Opponent.SocketId, 'RoomUpdated', this.ToPublicPayload(Room, OpponentColor));
    }
    return { Ok: true, Room: this.ToPublicPayload(Room, Color) };
  }

  MakeMove(Socket, Cells, DirIndex) {
    const Room = this.Rooms.FindByCode(Socket.data.RoomCode);
    const Color = Socket.data.Color;

    if (!Room || !Color) return { Ok: false, ErrorCode: 'RoomNotFound' };
    if (!Room.Players[Engine.Black] || !Room.Players[Engine.White]) return { Ok: false, ErrorCode: 'WaitingOpponent' };
    if (Room.State.Winner) return { Ok: false, ErrorCode: 'GameEnded' };
    if (Room.State.Turn !== Color) return { Ok: false, ErrorCode: 'NotYourTurn' };

    if (Room.Clocks && Room.Clocks.LastTick) {
      const Now = Date.now();
      const Elapsed = Math.floor((Now - Room.Clocks.LastTick) / 1000);
      Room.Clocks[Color] = Math.max(0, Room.Clocks[Color] - Elapsed);
      if (Room.Clocks[Color] <= 0) {
        this.FinishByTimeout(Room, Color);
        return { Ok: false, ErrorCode: 'TimeOut' };
      }
      Room.Clocks.LastTick = Now;
    }

    const NextState = Engine.ApplyMove(Room.State, Cells, DirIndex);
    if (!NextState) return { Ok: false, ErrorCode: 'InvalidMove' };

    Room.State = NextState;
    Room.Snapshots.push({
      Board: NextState.Board,
      Captured: { ...NextState.Captured },
      LastMove: NextState.LastMove
    });
    if (Room.Snapshots.length > Constants.MaxSnapshotsPerRoom) {
      Room.Snapshots.splice(1, Room.Snapshots.length - Constants.MaxSnapshotsPerRoom);
    }
    Room.DrawOffer = null;
    Room.LastActivity = Date.now();

    if (NextState.Winner) {
      if (Room.Clocks) Room.Clocks.LastTick = null;
      this.PushSystemChat(Room, 'PlayerWonByEject', { Username: Room.Players[Color].Username });
      this.MarkRoomPlayersOnline(Room);
    }

    this.EmitRoomUpdate(Room);
    return { Ok: true };
  }

  SendRoomChat(Socket, Text, Image = null) {
    const Room = this.Rooms.FindByCode(Socket.data.RoomCode);
    const Color = Socket.data.Color;
    const IsSpectator = Boolean(Socket.data.IsSpectator && !Color);
    if (!Room || (!Color && !IsSpectator)) return { Ok: false, ErrorCode: 'RoomNotFound' };

    const Clean = Sanitizer.SanitizeText(Text, 220);
    const CleanImage = Image ? Sanitizer.SanitizeChatImage(Image) : null;
    if (Image && !CleanImage && !Clean) return { Ok: false, ErrorCode: 'InvalidImage' };
    if (!Clean && !CleanImage) return { Ok: false, ErrorCode: 'EmptyMessage' };

    const SpecRecord = IsSpectator && Room.Spectators ? Room.Spectators.get(Socket.id) : null;
    const SenderName = IsSpectator
      ? ((SpecRecord && SpecRecord.Username) || 'Spectator')
      : (Room.Players[Color] ? Room.Players[Color].Username : 'Player');

    const Msg = {
      System: false,
      IsSpectator,
      Color: IsSpectator ? 0 : Color,
      Username: SenderName,
      Text: Clean,
      Image: CleanImage,
      Timestamp: Date.now()
    };
    Room.ChatHistory.push(Msg);

    let ImageCount = Room.ChatHistory.filter((Item) => Boolean(Item.Image)).length;
    while (ImageCount > Constants.MaxRoomImagesInHistory) {
      const OldestImgIdx = Room.ChatHistory.findIndex((Item) => Boolean(Item.Image));
      if (OldestImgIdx === -1) break;
      if (Room.ChatHistory[OldestImgIdx].Text || Room.ChatHistory[OldestImgIdx].System) {
        Room.ChatHistory[OldestImgIdx] = { ...Room.ChatHistory[OldestImgIdx], Image: null };
      } else {
        Room.ChatHistory.splice(OldestImgIdx, 1);
      }
      ImageCount--;
    }

    if (Room.ChatHistory.length > Constants.MaxChatHistory) Room.ChatHistory.shift();

    if (IsSpectator && !Room.State.Winner) {
      if (Room.Spectators) {
        for (const Spec of Room.Spectators.values()) {
          if (Spec && Spec.SocketId) {
            this.Emit.ToSocket(Spec.SocketId, 'ChatMessageReceived', Msg);
          }
        }
      }
    } else {
      this.Emit.ToRoom(Room.Code, 'ChatMessageReceived', Msg);
    }
    return { Ok: true };
  }

  Resign(Socket) {
    const Room = this.Rooms.FindByCode(Socket.data.RoomCode);
    const Color = Socket.data.Color;
    if (!Room || !Color || Room.State.Winner) return;

    Room.State.Winner = Color === Engine.Black ? Engine.White : Engine.Black;
    Room.State.EndReason = 'resign';
    if (Room.Clocks) Room.Clocks.LastTick = null;
    Room.LastActivity = Date.now();

    this.PushSystemChat(Room, 'PlayerResigned', { Username: Room.Players[Color].Username });
    this.MarkRoomPlayersOnline(Room);
    this.EmitRoomUpdate(Room);
  }

  OfferDraw(Socket) {
    const Room = this.Rooms.FindByCode(Socket.data.RoomCode);
    const Color = Socket.data.Color;
    if (!Room || !Color || Room.State.Winner) return;
    if (!Room.Players[Engine.Black] || !Room.Players[Engine.White]) return;

    Room.DrawOffer = Color;
    this.PushSystemChat(Room, 'DrawOffered', { Username: Room.Players[Color].Username });
    this.EmitRoomUpdate(Room);
  }

  RespondDraw(Socket, Accept) {
    const Room = this.Rooms.FindByCode(Socket.data.RoomCode);
    const Color = Socket.data.Color;
    if (!Room || !Color || Room.State.Winner) return;

    if (Accept && Room.DrawOffer && Room.DrawOffer !== Color) {
      Room.State.Winner = 'draw';
      Room.State.EndReason = 'draw';
      if (Room.Clocks) Room.Clocks.LastTick = null;
      this.PushSystemChat(Room, 'DrawAccepted');
      this.MarkRoomPlayersOnline(Room);
    } else if (Room.DrawOffer && Room.DrawOffer !== Color) {
      this.PushSystemChat(Room, 'DrawDeclined', { Username: Room.Players[Color].Username });
    }
    Room.DrawOffer = null;
    this.EmitRoomUpdate(Room);
  }

  ResolvePlayerColor(Room, Socket) {
    if (Socket.data.Color) return Socket.data.Color;
    const UserId = Socket.data.UserId;
    if (!UserId) return null;
    if (Room.Players[Engine.Black] && Room.Players[Engine.Black].UserId === UserId) return Engine.Black;
    if (Room.Players[Engine.White] && Room.Players[Engine.White].UserId === UserId) return Engine.White;
    return null;
  }

  RequestRematch(Socket, RoomCode) {
    const Room = this.Rooms.FindByCode(RoomCode || Socket.data.RoomCode);
    if (!Room || !Room.State.Winner) return { Ok: false, ErrorCode: 'RoomNotFound' };

    const Color = this.ResolvePlayerColor(Room, Socket);
    if (!Color) return { Ok: false, ErrorCode: 'InvalidSession' };

    const OppColor = Color === Engine.Black ? Engine.White : Engine.Black;
    const Opponent = Room.Players[OppColor];
    if (!Opponent) return { Ok: false, ErrorCode: 'OpponentUnavailable' };

    const OppUser = Opponent.UserId ? this.Users.FindById(Opponent.UserId) : null;
    if (OppUser && OppUser.Status === 'in_game' && OppUser.RoomCode !== Room.Code) {
      return { Ok: false, ErrorCode: 'OpponentInNewGame' };
    }

    const TargetSid = (OppUser && OppUser.SocketId) || Opponent.SocketId;
    if (!TargetSid || !this.Emit.IsSocketConnected(TargetSid)) {
      return { Ok: false, ErrorCode: 'UserOffline' };
    }

    if (Room.RematchOffer && Room.RematchOffer !== Color) {
      this.RespondRematch(Socket, Room.Code, true);
      return { Ok: true, AutoAccepted: true };
    }

    if (Room.RematchOffer === Color) {
      return { Ok: true };
    }

    Room.RematchOffer = Color;
    Room.LastActivity = Date.now();
    this.PushSystemChat(Room, 'RematchOffered', { Username: Room.Players[Color].Username });

    this.Emit.ToSocket(TargetSid, 'RematchIncoming', {
      RoomCode: Room.Code,
      FromUser: {
        UserId: Room.Players[Color].UserId,
        Username: Room.Players[Color].Username,
        Tag: Room.Players[Color].Tag,
        Avatar: Room.Players[Color].Avatar,
        Elo: Room.Players[Color].Elo
      },
      Layout: Room.Layout,
      TimeControl: Room.TimeControl
    });

    return { Ok: true };
  }

  RespondRematch(Socket, RoomCode, Accept) {
    const Room = this.Rooms.FindByCode(RoomCode || Socket.data.RoomCode);
    if (!Room) return;

    const Color = this.ResolvePlayerColor(Room, Socket);
    if (!Color) return;
    const OppColor = Color === Engine.Black ? Engine.White : Engine.Black;

    if (Accept && Room.RematchOffer && Room.RematchOffer !== Color) {
      const OldBlack = Room.Players[Engine.Black];
      const OldWhite = Room.Players[Engine.White];

      if (OldBlack && OldBlack.UserId && this.Users.FindById(OldBlack.UserId)) {
        OldBlack.SocketId = this.Users.FindById(OldBlack.UserId).SocketId;
        OldBlack.Connected = true;
      }
      if (OldWhite && OldWhite.UserId && this.Users.FindById(OldWhite.UserId)) {
        OldWhite.SocketId = this.Users.FindById(OldWhite.UserId).SocketId;
        OldWhite.Connected = true;
      }

      Room.Players[Engine.Black] = OldWhite;
      Room.Players[Engine.White] = OldBlack;
      Room.State = Engine.CreateGameState(Room.Layout);
      Room.Snapshots = [{ Board: Room.State.Board, Captured: { ...Room.State.Captured }, LastMove: null }];
      Room.RematchOffer = null;
      Room.DrawOffer = null;
      if (Room.TimeControl > 0) {
        Room.Clocks = { [Engine.Black]: Room.TimeControl, [Engine.White]: Room.TimeControl, LastTick: Date.now() };
      }

      const BlackSocket = this.Emit.GetSocket(Room.Players[Engine.Black].SocketId);
      const WhiteSocket = this.Emit.GetSocket(Room.Players[Engine.White].SocketId);
      this.BindSocketToRoom(BlackSocket, Room.Code, Engine.Black, Room.Players[Engine.Black].Token);
      this.BindSocketToRoom(WhiteSocket, Room.Code, Engine.White, Room.Players[Engine.White].Token);

      this.Social.SetUserStatus(Room.Players[Engine.Black].UserId, 'in_game', Room.Code);
      this.Social.SetUserStatus(Room.Players[Engine.White].UserId, 'in_game', Room.Code);
      this.PushSystemChat(Room, 'RematchAccepted');

      if (BlackSocket) {
        BlackSocket.emit('MatchFound', { Token: Room.Players[Engine.Black].Token, Room: this.ToPublicPayload(Room, Engine.Black) });
      }
      if (WhiteSocket) {
        WhiteSocket.emit('MatchFound', { Token: Room.Players[Engine.White].Token, Room: this.ToPublicPayload(Room, Engine.White) });
      }
      if (Room.Spectators && Room.Spectators.size > 0) {
        const SpectatorPayload = this.ToPublicPayload(Room, null);
        for (const Spec of Room.Spectators.values()) {
          if (Spec && Spec.SocketId) {
            this.Emit.ToSocket(Spec.SocketId, 'RoomUpdated', SpectatorPayload);
          }
        }
      }
      return;
    }

    Room.RematchOffer = null;
    const DeclinerName = Room.Players[Color] ? Room.Players[Color].Username : 'Opponent';
    this.PushSystemChat(Room, 'RematchDeclined', { Username: DeclinerName });

    const OppUser = Room.Players[OppColor] && Room.Players[OppColor].UserId
      ? this.Users.FindById(Room.Players[OppColor].UserId)
      : null;
    const OppSid = (OppUser && OppUser.SocketId) || (Room.Players[OppColor] && Room.Players[OppColor].SocketId);
    if (OppSid) this.Emit.ToSocket(OppSid, 'RematchDeclined', { Username: DeclinerName });
  }

  HandleDisconnect(Socket, ExplicitLeave) {
    const Code = Socket.data.RoomCode;
    const Color = Socket.data.Color;
    if (Socket.data.IsSpectator && !Color) {
      this.DetachSpectator(Socket);
      return;
    }
    if (!Code || !Color) return;
    const Room = this.Rooms.FindByCode(Code);
    if (!Room) return;

    const OppColor = Color === Engine.Black ? Engine.White : Engine.Black;
    const Player = Room.Players[Color];

    if (Player && Player.SocketId === Socket.id) {
      if (Player.UserId) this.Social.SetUserStatus(Player.UserId, 'online', null);

      if (ExplicitLeave) {
        if (Room.Players[OppColor] && !Room.State.Winner) {
          Room.State.Winner = OppColor;
          Room.State.EndReason = 'resign';
          if (Room.Clocks) Room.Clocks.LastTick = null;
          this.PushSystemChat(Room, 'PlayerResigned', { Username: Player.Username });
          if (Room.Players[OppColor].UserId) {
            this.Social.SetUserStatus(Room.Players[OppColor].UserId, 'online', null);
          }
        }
        if (!Room.State.Winner) {
          Room.Players[Color] = null;
        } else {
          Player.Connected = false;
        }
      } else {
        Player.Connected = false;
        if (Room.Players[OppColor] && !Room.State.Winner) {
          Player.DisconnectDeadline = Date.now() + Constants.AbandonGraceMs;
          this.PushSystemChat(Room, 'PlayerDisconnected', { Username: Player.Username });
        }
      }
    }

    Socket.leave(Code);
    Socket.data.RoomCode = null;
    Socket.data.Color = null;

    const Opponent = Room.Players[OppColor];
    if (Opponent && Opponent.SocketId) {
      this.Emit.ToSocket(Opponent.SocketId, 'RoomUpdated', this.ToPublicPayload(Room, OppColor));
    }

    const BlackAlive = Room.Players[Engine.Black] && Room.Players[Engine.Black].Connected;
    const WhiteAlive = Room.Players[Engine.White] && Room.Players[Engine.White].Connected;
    if (!BlackAlive && !WhiteAlive && ExplicitLeave && !Room.State.Winner) {
      this.Rooms.Delete(Code);
    }
  }

  FinishByTimeout(Room, TimedOutColor) {
    Room.Clocks[TimedOutColor] = 0;
    Room.Clocks.LastTick = null;
    Room.State.Winner = TimedOutColor === Engine.Black ? Engine.White : Engine.Black;
    Room.State.EndReason = 'timeout';
    this.PushSystemChat(Room, 'PlayerTimedOut', { Username: Room.Players[TimedOutColor].Username });
    this.MarkRoomPlayersOnline(Room);
    this.EmitRoomUpdate(Room);
  }

  MarkRoomPlayersOnline(Room) {
    if (Room.Players[Engine.Black] && Room.Players[Engine.Black].UserId) {
      this.Social.SetUserStatus(Room.Players[Engine.Black].UserId, 'online', null);
    }
    if (Room.Players[Engine.White] && Room.Players[Engine.White].UserId) {
      this.Social.SetUserStatus(Room.Players[Engine.White].UserId, 'online', null);
    }
  }

  ProcessTick(Now) {
    for (const Room of this.Rooms.GetAll()) {
      if (Room.State.Winner) continue;
      if (!Room.Players[Engine.Black] || !Room.Players[Engine.White]) continue;

      for (const Color of [Engine.Black, Engine.White]) {
        const Player = Room.Players[Color];
        if (Player && !Player.Connected && Player.DisconnectDeadline && Now >= Player.DisconnectDeadline) {
          Room.State.Winner = Color === Engine.Black ? Engine.White : Engine.Black;
          Room.State.EndReason = 'abandon';
          if (Room.Clocks) Room.Clocks.LastTick = null;
          this.PushSystemChat(Room, 'PlayerAbandoned', { Username: Player.Username });
          this.MarkRoomPlayersOnline(Room);
          this.EmitRoomUpdate(Room);
          break;
        }
      }

      if (Room.State.Winner) continue;

      if (Room.Clocks && Room.Clocks.LastTick) {
        const Turn = Room.State.Turn;
        const Elapsed = Math.floor((Now - Room.Clocks.LastTick) / 1000);
        if (Room.Clocks[Turn] - Elapsed <= 0) {
          this.FinishByTimeout(Room, Turn);
        }
      }
    }
  }
}

module.exports = RoomService;
