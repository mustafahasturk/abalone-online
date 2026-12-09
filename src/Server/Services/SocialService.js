'use strict';

const Constants = require('../Domain/Constants');
const Sanitizer = require('../Domain/Sanitizer');

class SocialService {
  constructor(UserRepository, Emitter, GroupRepository = null, RoomRepository = null, PushService = null) {
    this.Users = UserRepository;
    this.Emit = Emitter;
    this.Groups = GroupRepository;
    this.Rooms = RoomRepository;
    this.Push = PushService;
  }

  IsSocketActivelyPlaying(Socket) {
    if (!Socket || Socket.data.IsSpectator || !Socket.data.Color || !Socket.data.RoomCode) {
      return false;
    }
    if (!this.Rooms) return true;
    const Room = this.Rooms.FindByCode(Socket.data.RoomCode);
    return Boolean(Room && !Room.State.Winner);
  }

  SetUserStatus(UserId, Status, RoomCode = null) {
    if (!UserId) return;
    const User = this.Users.FindById(UserId);
    if (!User) return;
    User.Status = Status;
    User.RoomCode = RoomCode;
    if (RoomCode) User.LastRoomCode = RoomCode;

    this.Emit.Broadcast('FriendStatusChanged', {
      UserId: User.UserId,
      Username: User.Username,
      Tag: User.Tag,
      Avatar: User.Avatar,
      Elo: User.Elo,
      Status: User.Status,
      RoomCode: User.Status === 'in_game' ? (User.RoomCode || null) : null
    });
  }

  RegisterUser(Socket, Payload = {}) {
    if (!Payload.UserId || typeof Payload.UserId !== 'string') {
      return { Ok: false, ErrorCode: 'InvalidUser' };
    }

    const UserId = Payload.UserId.slice(0, 40);
    if (Socket.data.UserId && Socket.data.UserId !== UserId) {
      this.Users.RemoveBySocket(Socket.data.UserId, Socket.id);
      this.Emit.Broadcast('FriendStatusChanged', { UserId: Socket.data.UserId, Status: 'offline' });
    }
    const ActivelyPlaying = this.IsSocketActivelyPlaying(Socket);
    const Record = this.Users.Register({
      UserId,
      SocketId: Socket.id,
      Username: Sanitizer.SanitizeName(Payload.Username),
      Tag: Sanitizer.ComputeUserTag(UserId),
      Avatar: Sanitizer.SanitizeAvatar(Payload.Avatar),
      Elo: Math.max(100, Math.min(3500, Number(Payload.Elo) || 1000)),
      Status: ActivelyPlaying ? 'in_game' : 'online',
      RoomCode: ActivelyPlaying ? Socket.data.RoomCode : null,
      Backgrounded: Boolean(Payload.Backgrounded),
      DeviceId: typeof Payload.DeviceId === 'string' ? Payload.DeviceId.slice(0, 64) : null
    });

    Socket.data.UserId = UserId;

    this.Emit.Broadcast('FriendStatusChanged', {
      UserId: Record.UserId,
      Username: Record.Username,
      Tag: Record.Tag,
      Avatar: Record.Avatar,
      Elo: Record.Elo,
      Status: Record.Status,
      RoomCode: Record.Status === 'in_game' ? (Record.RoomCode || null) : null
    });

    const PendingRemovals = this.Users.DrainFriendRemovals(UserId);
    for (const RemovedById of PendingRemovals) {
      Socket.emit('FriendRemoved', { UserId: RemovedById });
    }

    const PendingRequests = this.Users.DrainFriendRequests(UserId);
    for (const FromUser of PendingRequests) {
      Socket.emit('FriendRequestReceived', { FromUser });
    }

    const PendingAccepts = this.Users.DrainFriendAccepts(UserId);
    for (const AcceptedUser of PendingAccepts) {
      Socket.emit('FriendRequestAccepted', { User: AcceptedUser });
    }

    const PendingMessages = this.Users.DrainMessages(UserId);
    const DeliveredBySender = new Map();
    for (const Msg of PendingMessages) {
      Socket.emit('DirectMessageReceived', Msg);
      if (Msg.FromUserId && Msg.MsgId) {
        if (!DeliveredBySender.has(Msg.FromUserId)) DeliveredBySender.set(Msg.FromUserId, []);
        DeliveredBySender.get(Msg.FromUserId).push(Msg.MsgId);
      }
    }

    for (const [SenderId, MsgIds] of DeliveredBySender.entries()) {
      const Sender = this.Users.FindById(SenderId);
      if (Sender) {
        this.Emit.ToSocket(Sender.SocketId, 'DirectMessagesDelivered', { PeerId: UserId, MsgIds });
      }
    }

    if (this.Groups) {
      const PendingGroupEvents = this.Groups.DrainGroupEvents(UserId);
      for (const Event of PendingGroupEvents) {
        if (Event.Type === 'deleted') {
          Socket.emit('GroupDeleted', { GroupId: Event.GroupId });
        } else if (Event.Group) {
          Socket.emit('GroupSynced', { Group: Event.Group });
        }
      }

      const PendingGroupMsgs = this.Groups.DrainGroupMessages(UserId);
      for (const Payload of PendingGroupMsgs) {
        Socket.emit('GroupMessageReceived', Payload);
      }
    }

    return { Ok: true };
  }

  SetUserBackground(UserId, Backgrounded) {
    if (!UserId) return;
    const User = this.Users.FindById(UserId);
    if (User) User.Backgrounded = Boolean(Backgrounded);
  }

  HandleDisconnect(Socket) {
    const UserId = Socket.data.UserId;
    const Removed = this.Users.RemoveBySocket(UserId, Socket.id);
    if (Removed) {
      this.Emit.Broadcast('FriendStatusChanged', { UserId, Status: 'offline' });
    }
  }

  GetActiveUsers(ExcludeUserId) {
    return { Ok: true, Users: this.Users.GetActiveUsers(ExcludeUserId) };
  }

  SearchUsers(Query, ExcludeUserId) {
    return { Ok: true, Users: this.Users.SearchOnline(Query, ExcludeUserId) };
  }

  GetStatuses(UserIds = []) {
    return { Ok: true, Statuses: this.Users.GetStatuses(UserIds) };
  }

  GetUserPreview(UserId) {
    const User = this.Users.GetUserPreview(UserId);
    if (!User) return { Ok: false, ErrorCode: 'InvalidUser' };
    return { Ok: true, User };
  }

  SendFriendRequest(FromUserId, ToUserId) {
    const FromUser = this.Users.FindById(FromUserId);
    if (!FromUser) return { Ok: false, ErrorCode: 'ProfileRequired' };
    if (!ToUserId || typeof ToUserId !== 'string' || FromUserId === ToUserId) {
      return { Ok: false, ErrorCode: 'InvalidUser' };
    }

    this.Users.ClearOfflineRemoval(ToUserId, FromUserId);
    this.Users.ClearOfflineRemoval(FromUserId, ToUserId);

    const RequestInfo = {
      UserId: FromUser.UserId,
      Username: FromUser.Username,
      Tag: FromUser.Tag,
      Avatar: FromUser.Avatar,
      Elo: FromUser.Elo
    };

    const Target = this.Users.FindById(ToUserId);
    if (Target) {
      this.Emit.ToSocket(Target.SocketId, 'FriendRequestReceived', { FromUser: RequestInfo });
      if (Target.Backgrounded && this.Push) {
        this.Push.NotifyFriendRequest(ToUserId, RequestInfo);
      }
      return { Ok: true, Queued: false };
    }

    this.Users.EnqueueFriendRequest(ToUserId, RequestInfo);
    if (this.Push) this.Push.NotifyFriendRequest(ToUserId, RequestInfo);
    return { Ok: true, Queued: true };
  }

  RespondFriendRequest(FromUserId, ToUserId, Accept) {
    const Me = this.Users.FindById(FromUserId);
    if (!Me || !ToUserId || typeof ToUserId !== 'string' || !Accept) {
      return { Ok: true };
    }

    this.Users.ClearOfflineRemoval(ToUserId, FromUserId);
    this.Users.ClearOfflineRemoval(FromUserId, ToUserId);

    const UserInfo = {
      UserId: Me.UserId,
      Username: Me.Username,
      Tag: Me.Tag,
      Avatar: Me.Avatar,
      Elo: Me.Elo,
      Status: Me.Status,
      RoomCode: Me.Status === 'in_game' ? (Me.RoomCode || null) : null
    };

    const Target = this.Users.FindById(ToUserId);
    if (Target) {
      this.Emit.ToSocket(Target.SocketId, 'FriendRequestAccepted', { User: UserInfo });
      if (Target.Backgrounded && this.Push) {
        this.Push.NotifyFriendAccepted(ToUserId, UserInfo);
      }
      return { Ok: true, TargetStatus: Target.Status };
    }

    this.Users.EnqueueFriendAccept(ToUserId, UserInfo);
    if (this.Push) this.Push.NotifyFriendAccepted(ToUserId, UserInfo);
    return { Ok: true, TargetStatus: 'offline' };
  }

  RemoveFriend(FromUserId, TargetUserId) {
    if (!FromUserId || !TargetUserId || typeof TargetUserId !== 'string' || FromUserId === TargetUserId) {
      return { Ok: false, ErrorCode: 'InvalidUser' };
    }

    this.Users.ClearPendingFriendEventsBetween(FromUserId, TargetUserId);

    const Target = this.Users.FindById(TargetUserId);
    if (Target) {
      this.Emit.ToSocket(Target.SocketId, 'FriendRemoved', { UserId: FromUserId });
    } else {
      this.Users.EnqueueFriendRemoval(TargetUserId, FromUserId);
    }

    return { Ok: true };
  }

  SendDirectMessage(FromUserId, ToUserId, Text, Image = null, Audio = null, AudioDuration = 0) {
    const FromUser = this.Users.FindById(FromUserId);
    if (!FromUser) return { Ok: false, ErrorCode: 'ProfileRequired' };
    if (!ToUserId || typeof ToUserId !== 'string') return { Ok: false, ErrorCode: 'InvalidUser' };

    const CleanText = Sanitizer.SanitizeText(Text, 300);
    const CleanImage = Image ? Sanitizer.SanitizeChatImage(Image) : null;
    const CleanAudio = Audio ? Sanitizer.SanitizeChatAudio(Audio) : null;
    const CleanDuration = CleanAudio ? Sanitizer.SanitizeAudioDuration(AudioDuration) : 0;
    if (Image && !CleanImage && !CleanText && !CleanAudio) return { Ok: false, ErrorCode: 'InvalidImage' };
    if (Audio && !CleanAudio && !CleanText && !CleanImage) return { Ok: false, ErrorCode: 'InvalidAudio' };
    if (!CleanText && !CleanImage && !CleanAudio) return { Ok: false, ErrorCode: 'EmptyMessage' };

    const MessagePayload = {
      MsgId: 'dm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      FromUserId: FromUser.UserId,
      FromUsername: FromUser.Username,
      FromTag: FromUser.Tag,
      FromAvatar: FromUser.Avatar,
      FromElo: FromUser.Elo,
      ToUserId,
      Text: CleanText,
      Image: CleanImage,
      Audio: CleanAudio,
      AudioDuration: CleanDuration,
      Timestamp: Date.now()
    };

    const Target = this.Users.FindById(ToUserId);
    if (Target) {
      this.Emit.ToSocket(Target.SocketId, 'DirectMessageReceived', MessagePayload);
      if (Target.Backgrounded && this.Push) {
        this.Push.NotifyDirectMessage(ToUserId, MessagePayload);
      }
      return { Ok: true, Queued: false, Message: MessagePayload };
    }

    this.Users.EnqueueMessage(ToUserId, MessagePayload);
    if (this.Push) this.Push.NotifyDirectMessage(ToUserId, MessagePayload);
    return { Ok: true, Queued: true, Message: MessagePayload };
  }

  SendChallenge(FromUserId, ToUserId, Layout, TimeControl) {
    const FromUser = this.Users.FindById(FromUserId);
    const Target = this.Users.FindById(ToUserId);
    if (!FromUser) return { Ok: false, ErrorCode: 'ProfileRequired' };
    if (!Target) return { Ok: false, ErrorCode: 'UserOffline' };
    if (Target.Status === 'in_game') return { Ok: false, ErrorCode: 'UserInGame' };

    this.Emit.ToSocket(Target.SocketId, 'ChallengeReceived', {
      FromUser: {
        UserId: FromUser.UserId,
        Username: FromUser.Username,
        Tag: FromUser.Tag,
        Avatar: FromUser.Avatar,
        Elo: FromUser.Elo
      },
      Layout: Sanitizer.ValidateLayout(Layout),
      TimeControl: Sanitizer.ValidateTimeControl(TimeControl)
    });
    return { Ok: true };
  }

  ResolveMemberRecord(UserId, Hint = null) {
    const CleanId = typeof UserId === 'string' ? UserId.slice(0, 40) : '';
    const Preview = CleanId ? this.Users.GetUserPreview(CleanId) : null;
    if (Preview) {
      return {
        UserId: Preview.UserId,
        Username: Preview.Username,
        Tag: Preview.Tag,
        Avatar: Preview.Avatar,
        Elo: Preview.Elo
      };
    }
    const FallbackName = Hint && Hint.Username ? Hint.Username : 'Player';
    return {
      UserId: CleanId,
      Username: Sanitizer.SanitizeName(FallbackName),
      Tag: (Hint && Hint.Tag) || Sanitizer.ComputeUserTag(CleanId),
      Avatar: Sanitizer.SanitizeAvatar(Hint && Hint.Avatar),
      Elo: Math.max(100, Math.min(3500, Number(Hint && Hint.Elo) || 1000))
    };
  }

  SanitizeGroupAvatar(Value) {
    if (!Value || typeof Value !== 'string') return '';
    const Clean = Sanitizer.SanitizeAvatar(Value);
    return Clean.startsWith('data:image/') ? Clean : '';
  }

  RestoreGroupFromSnapshot(CallerId, GroupId, Snapshot) {
    if (!this.Groups || !Snapshot || typeof GroupId !== 'string' || !Array.isArray(Snapshot.Members)) {
      return null;
    }
    const Members = [];
    const Seen = new Set();
    for (const Raw of Snapshot.Members) {
      if (!Raw || typeof Raw.UserId !== 'string') continue;
      const CleanId = Raw.UserId.slice(0, 40);
      if (!CleanId || Seen.has(CleanId)) continue;
      Seen.add(CleanId);
      Members.push(this.ResolveMemberRecord(CleanId, Raw));
      if (Members.length >= Constants.MaxGroupMembers) break;
    }
    if (!Seen.has(CallerId) || Members.length < 2) return null;

    const Group = {
      GroupId: GroupId.slice(0, 48),
      Name: Sanitizer.SanitizeText(Snapshot.Name, 24) || 'Group',
      Avatar: this.SanitizeGroupAvatar(Snapshot.Avatar),
      Members,
      CreatedAt: Number(Snapshot.CreatedAt) || Date.now(),
      UpdatedAt: Date.now()
    };
    return this.Groups.Save(Group);
  }

  NotifyGroupSynced(Group, ExcludeUserId = null) {
    if (!this.Groups || !Group) return;
    for (const Member of Group.Members) {
      if (ExcludeUserId && Member.UserId === ExcludeUserId) continue;
      const Target = this.Users.FindById(Member.UserId);
      if (Target) {
        this.Emit.ToSocket(Target.SocketId, 'GroupSynced', { Group });
      } else {
        this.Groups.EnqueueGroupEvent(Member.UserId, { Type: 'synced', GroupId: Group.GroupId, Group });
      }
    }
  }

  NotifyGroupDeleted(MemberIds, GroupId, ExcludeUserId = null) {
    if (!this.Groups || !GroupId) return;
    for (const MemberId of MemberIds) {
      if (ExcludeUserId && MemberId === ExcludeUserId) continue;
      const Target = this.Users.FindById(MemberId);
      if (Target) {
        this.Emit.ToSocket(Target.SocketId, 'GroupDeleted', { GroupId });
      } else {
        this.Groups.EnqueueGroupEvent(MemberId, { Type: 'deleted', GroupId });
      }
    }
  }

  CreateGroup(CreatorId, Name, MemberIds = [], MemberHints = {}, Avatar = '') {
    if (!this.Groups) return { Ok: false, ErrorCode: 'InvalidUser' };
    const Creator = this.Users.FindById(CreatorId);
    if (!Creator) return { Ok: false, ErrorCode: 'ProfileRequired' };

    const CleanIds = [];
    const Seen = new Set([CreatorId]);
    if (Array.isArray(MemberIds)) {
      for (const RawId of MemberIds) {
        if (typeof RawId !== 'string') continue;
        const CleanId = RawId.slice(0, 40);
        if (!CleanId || Seen.has(CleanId)) continue;
        Seen.add(CleanId);
        CleanIds.push(CleanId);
      }
    }

    if (CleanIds.length === 0) return { Ok: false, ErrorCode: 'GroupMinMembers' };
    if (CleanIds.length + 1 > Constants.MaxGroupMembers) return { Ok: false, ErrorCode: 'GroupFull' };

    const Members = [this.ResolveMemberRecord(CreatorId)];
    for (const MemberId of CleanIds) {
      const Hint = MemberHints && typeof MemberHints === 'object' ? MemberHints[MemberId] : null;
      Members.push(this.ResolveMemberRecord(MemberId, Hint));
    }

    const CleanName = Sanitizer.SanitizeText(Name, 24)
      || Members.map((M) => M.Username).join(', ').slice(0, 24)
      || 'Group';

    const Group = {
      GroupId: 'grp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      Name: CleanName,
      Avatar: this.SanitizeGroupAvatar(Avatar),
      Members,
      CreatedAt: Date.now(),
      UpdatedAt: Date.now()
    };

    this.Groups.Save(Group);
    this.NotifyGroupSynced(Group, CreatorId);
    return { Ok: true, Group };
  }

  UpdateGroup(CallerId, GroupId, Name, Avatar, GroupSnapshot = null) {
    if (!this.Groups) return { Ok: false, ErrorCode: 'InvalidUser' };
    const Caller = this.Users.FindById(CallerId);
    if (!Caller) return { Ok: false, ErrorCode: 'ProfileRequired' };

    const Group = this.Groups.FindById(GroupId) || this.RestoreGroupFromSnapshot(CallerId, GroupId, GroupSnapshot);
    if (!Group || !Group.Members.some((M) => M.UserId === CallerId)) {
      return { Ok: false, ErrorCode: 'InvalidUser' };
    }

    if (Name !== undefined) {
      const CleanName = Sanitizer.SanitizeText(Name, 24);
      if (CleanName) Group.Name = CleanName;
    }
    if (Avatar !== undefined) {
      Group.Avatar = this.SanitizeGroupAvatar(Avatar);
    }

    this.Groups.Save(Group);
    this.NotifyGroupSynced(Group, CallerId);
    return { Ok: true, Group };
  }

  AddGroupMember(CallerId, GroupId, TargetUserId, GroupSnapshot = null, TargetHint = null) {
    if (!this.Groups) return { Ok: false, ErrorCode: 'InvalidUser' };
    const Caller = this.Users.FindById(CallerId);
    if (!Caller) return { Ok: false, ErrorCode: 'ProfileRequired' };
    if (!TargetUserId || typeof TargetUserId !== 'string' || TargetUserId === CallerId) {
      return { Ok: false, ErrorCode: 'InvalidUser' };
    }

    let Group = this.Groups.FindById(GroupId) || this.RestoreGroupFromSnapshot(CallerId, GroupId, GroupSnapshot);
    if (!Group || !Group.Members.some((M) => M.UserId === CallerId)) {
      return { Ok: false, ErrorCode: 'InvalidUser' };
    }

    const CleanTargetId = TargetUserId.slice(0, 40);
    if (Group.Members.some((M) => M.UserId === CleanTargetId)) {
      return { Ok: true, Group };
    }
    if (Group.Members.length >= Constants.MaxGroupMembers) {
      return { Ok: false, ErrorCode: 'GroupFull' };
    }

    Group.Members = [...Group.Members, this.ResolveMemberRecord(CleanTargetId, TargetHint)];
    this.Groups.Save(Group);
    this.NotifyGroupSynced(Group, CallerId);
    return { Ok: true, Group };
  }

  LeaveGroup(CallerId, GroupId, GroupSnapshot = null) {
    if (!this.Groups || !CallerId || !GroupId) return { Ok: false, ErrorCode: 'InvalidUser' };
    let Group = this.Groups.FindById(GroupId) || this.RestoreGroupFromSnapshot(CallerId, GroupId, GroupSnapshot);
    if (!Group || !Group.Members.some((M) => M.UserId === CallerId)) {
      return { Ok: true, Deleted: true, GroupId };
    }

    const Remaining = Group.Members.filter((M) => M.UserId !== CallerId);
    if (Remaining.length < 2) {
      this.Groups.Delete(Group.GroupId);
      this.NotifyGroupDeleted(Remaining.map((M) => M.UserId), Group.GroupId, CallerId);
      return { Ok: true, Deleted: true, GroupId: Group.GroupId };
    }

    Group.Members = Remaining;
    this.Groups.Save(Group);
    this.NotifyGroupSynced(Group, CallerId);
    return { Ok: true, Deleted: false, GroupId: Group.GroupId, Group };
  }

  SendGroupMessage(FromUserId, GroupId, Text, Image = null, GroupSnapshot = null, Audio = null, AudioDuration = 0) {
    if (!this.Groups) return { Ok: false, ErrorCode: 'InvalidUser' };
    const FromUser = this.Users.FindById(FromUserId);
    if (!FromUser) return { Ok: false, ErrorCode: 'ProfileRequired' };

    let Group = this.Groups.FindById(GroupId) || this.RestoreGroupFromSnapshot(FromUserId, GroupId, GroupSnapshot);
    if (!Group || !Group.Members.some((M) => M.UserId === FromUserId)) {
      return { Ok: false, ErrorCode: 'InvalidUser' };
    }

    const CleanText = Sanitizer.SanitizeText(Text, 300);
    const CleanImage = Image ? Sanitizer.SanitizeChatImage(Image) : null;
    const CleanAudio = Audio ? Sanitizer.SanitizeChatAudio(Audio) : null;
    const CleanDuration = CleanAudio ? Sanitizer.SanitizeAudioDuration(AudioDuration) : 0;
    if (Image && !CleanImage && !CleanText && !CleanAudio) return { Ok: false, ErrorCode: 'InvalidImage' };
    if (Audio && !CleanAudio && !CleanText && !CleanImage) return { Ok: false, ErrorCode: 'InvalidAudio' };
    if (!CleanText && !CleanImage && !CleanAudio) return { Ok: false, ErrorCode: 'EmptyMessage' };

    const MessagePayload = {
      MsgId: 'gm_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      GroupId: Group.GroupId,
      FromUserId: FromUser.UserId,
      FromUsername: FromUser.Username,
      FromTag: FromUser.Tag,
      FromAvatar: FromUser.Avatar,
      Text: CleanText,
      Image: CleanImage,
      Audio: CleanAudio,
      AudioDuration: CleanDuration,
      Timestamp: Date.now()
    };

    let QueuedCount = 0;
    const FullPayload = { Message: MessagePayload, Group };
    for (const Member of Group.Members) {
      if (Member.UserId === FromUserId) continue;
      const Target = this.Users.FindById(Member.UserId);
      if (Target) {
        this.Emit.ToSocket(Target.SocketId, 'GroupMessageReceived', FullPayload);
        if (Target.Backgrounded && this.Push) {
          this.Push.NotifyGroupMessage(Member.UserId, Group.Name, MessagePayload);
        }
      } else {
        this.Groups.EnqueueGroupMessage(Member.UserId, FullPayload);
        if (this.Push) this.Push.NotifyGroupMessage(Member.UserId, Group.Name, MessagePayload);
        QueuedCount++;
      }
    }

    return { Ok: true, Message: MessagePayload, QueuedCount };
  }
}

module.exports = SocialService;
