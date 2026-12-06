'use strict';

const Constants = require('../Domain/Constants');
const Sanitizer = require('../Domain/Sanitizer');

class UserRepository {
  constructor() {
    this.OnlineUsers = new Map();
    this.UserDirectory = new Map();
    this.OfflineInbox = new Map();
    this.OfflineInboxMeta = new Map();
    this.OfflineFriendRequests = new Map();
    this.OfflineRequestMeta = new Map();
    this.OfflineFriendAccepts = new Map();
    this.OfflineAcceptMeta = new Map();
    this.OfflineFriendRemovals = new Map();
    this.OfflineRemovalMeta = new Map();
  }

  Register(UserRecord) {
    const Existing = this.OnlineUsers.get(UserRecord.UserId);
    const Tag = UserRecord.Tag || Sanitizer.ComputeUserTag(UserRecord.UserId);
    const Record = {
      ...UserRecord,
      Tag,
      LastRoomCode: Existing ? Existing.LastRoomCode : null
    };
    this.OnlineUsers.set(UserRecord.UserId, Record);

    if (!this.UserDirectory.has(Record.UserId) && this.UserDirectory.size >= 5000) {
      const OldestDirId = this.UserDirectory.keys().next().value;
      if (OldestDirId !== undefined) this.UserDirectory.delete(OldestDirId);
    }
    this.UserDirectory.delete(Record.UserId);
    this.UserDirectory.set(Record.UserId, {
      UserId: Record.UserId,
      Username: Record.Username,
      Tag,
      Avatar: Record.Avatar,
      Elo: Record.Elo,
      UpdatedAt: Date.now()
    });

    return Record;
  }

  FindById(UserId) {
    if (!UserId) return null;
    return this.OnlineUsers.get(UserId) || null;
  }

  RemoveBySocket(UserId, SocketId) {
    if (!UserId) return null;
    const User = this.OnlineUsers.get(UserId);
    if (User && User.SocketId === SocketId) {
      this.OnlineUsers.delete(UserId);
      return User;
    }
    return null;
  }

  Count() {
    return this.OnlineUsers.size;
  }

  GetActiveUsers(ExcludeUserId, Limit = 15) {
    const Results = [];
    for (const User of this.OnlineUsers.values()) {
      if (User.UserId === ExcludeUserId) continue;
      Results.push({
        UserId: User.UserId,
        Username: User.Username,
        Tag: User.Tag,
        Avatar: User.Avatar,
        Elo: User.Elo,
        Status: User.Status,
        RoomCode: User.Status === 'in_game' ? (User.RoomCode || null) : null
      });
    }
    Results.sort((A, B) => {
      const ScoreA = A.Status === 'online' ? 0 : 1;
      const ScoreB = B.Status === 'online' ? 0 : 1;
      return ScoreA - ScoreB || B.Elo - A.Elo;
    });
    return Results.slice(0, Limit);
  }

  SearchOnline(Query, ExcludeUserId) {
    const CleanQuery = String(Query || '').trim().toLowerCase();
    const Results = [];
    for (const User of this.OnlineUsers.values()) {
      if (User.UserId === ExcludeUserId) continue;
      const TagText = (User.Tag || '').toLowerCase();
      const FullName = `${User.Username.toLowerCase()}#${TagText}`;
      const Matches = !CleanQuery
        || User.Username.toLowerCase().includes(CleanQuery)
        || TagText.includes(CleanQuery)
        || FullName.includes(CleanQuery);
      if (Matches) {
        Results.push({
          UserId: User.UserId,
          Username: User.Username,
          Tag: User.Tag,
          Avatar: User.Avatar,
          Elo: User.Elo,
          Status: User.Status,
          RoomCode: User.Status === 'in_game' ? (User.RoomCode || null) : null
        });
      }
      if (Results.length >= 20) break;
    }
    return Results;
  }

  GetStatuses(UserIds) {
    const StatusMap = {};
    for (const Id of UserIds) {
      const User = this.OnlineUsers.get(Id);
      if (User) {
        StatusMap[Id] = {
          UserId: User.UserId,
          Username: User.Username,
          Tag: User.Tag,
          Avatar: User.Avatar,
          Elo: User.Elo,
          Status: User.Status,
          RoomCode: User.Status === 'in_game' ? (User.RoomCode || null) : null
        };
      }
    }
    return StatusMap;
  }

  GetUserPreview(UserId) {
    if (!UserId || typeof UserId !== 'string') return null;
    const Online = this.OnlineUsers.get(UserId);
    if (Online) {
      return {
        UserId: Online.UserId,
        Username: Online.Username,
        Tag: Online.Tag,
        Avatar: Online.Avatar,
        Elo: Online.Elo,
        Status: Online.Status
      };
    }
    const Saved = this.UserDirectory.get(UserId);
    if (Saved) {
      return {
        UserId: Saved.UserId,
        Username: Saved.Username,
        Tag: Saved.Tag,
        Avatar: Saved.Avatar,
        Elo: Saved.Elo,
        Status: 'offline'
      };
    }
    return null;
  }

  EnqueueMessage(ToUserId, Message) {
    if (!this.OfflineInbox.has(ToUserId) && this.OfflineInbox.size >= Constants.MaxOfflineInboxUsers) {
      const OldestUserId = this.OfflineInbox.keys().next().value;
      if (OldestUserId !== undefined) {
        this.OfflineInbox.delete(OldestUserId);
        this.OfflineInboxMeta.delete(OldestUserId);
      }
    }

    const Queue = this.OfflineInbox.get(ToUserId) || [];
    Queue.push(Message);

    let MediaCount = Queue.filter((Item) => Boolean(Item.Image || Item.Audio)).length;
    while (MediaCount > Constants.MaxOfflineImagesPerUser) {
      const OldestMediaIdx = Queue.findIndex((Item) => Boolean(Item.Image || Item.Audio));
      if (OldestMediaIdx === -1) break;
      if (Queue[OldestMediaIdx].Text) {
        Queue[OldestMediaIdx] = { ...Queue[OldestMediaIdx], Image: null, Audio: null, AudioDuration: 0 };
      } else {
        Queue.splice(OldestMediaIdx, 1);
      }
      MediaCount--;
    }

    while (Queue.length > Constants.MaxOfflineMessages) {
      Queue.shift();
    }

    this.OfflineInbox.delete(ToUserId);
    this.OfflineInbox.set(ToUserId, Queue);
    this.OfflineInboxMeta.set(ToUserId, Date.now());
  }

  DrainMessages(UserId) {
    const List = this.OfflineInbox.get(UserId) || [];
    if (List.length > 0) {
      this.OfflineInbox.delete(UserId);
      this.OfflineInboxMeta.delete(UserId);
    }
    return List;
  }

  EnqueueFriendRequest(ToUserId, FromUser) {
    const Queue = this.OfflineFriendRequests.get(ToUserId) || [];
    if (!Queue.some((Item) => Item.UserId === FromUser.UserId)) {
      Queue.push(FromUser);
      if (Queue.length > Constants.MaxOfflineRequests) Queue.shift();
      this.OfflineFriendRequests.set(ToUserId, Queue);
      this.OfflineRequestMeta.set(ToUserId, Date.now());
    }
  }

  DrainFriendRequests(UserId) {
    const List = this.OfflineFriendRequests.get(UserId) || [];
    if (List.length > 0) {
      this.OfflineFriendRequests.delete(UserId);
      this.OfflineRequestMeta.delete(UserId);
    }
    return List;
  }

  EnqueueFriendAccept(ToUserId, UserInfo) {
    if (!ToUserId || !UserInfo || !UserInfo.UserId) return;
    const Queue = this.OfflineFriendAccepts.get(ToUserId) || [];
    if (!Queue.some((Item) => Item.UserId === UserInfo.UserId)) {
      Queue.push(UserInfo);
      if (Queue.length > Constants.MaxOfflineRequests) Queue.shift();
      this.OfflineFriendAccepts.set(ToUserId, Queue);
      this.OfflineAcceptMeta.set(ToUserId, Date.now());
    }
  }

  DrainFriendAccepts(UserId) {
    const List = this.OfflineFriendAccepts.get(UserId) || [];
    if (List.length > 0) {
      this.OfflineFriendAccepts.delete(UserId);
      this.OfflineAcceptMeta.delete(UserId);
    }
    return List;
  }

  EnqueueFriendRemoval(ToUserId, FromUserId) {
    if (!ToUserId || !FromUserId) return;
    const Queue = this.OfflineFriendRemovals.get(ToUserId) || [];
    if (!Queue.includes(FromUserId)) {
      Queue.push(FromUserId);
      if (Queue.length > Constants.MaxOfflineRequests) Queue.shift();
      this.OfflineFriendRemovals.set(ToUserId, Queue);
      this.OfflineRemovalMeta.set(ToUserId, Date.now());
    }
  }

  DrainFriendRemovals(UserId) {
    const List = this.OfflineFriendRemovals.get(UserId) || [];
    if (List.length > 0) {
      this.OfflineFriendRemovals.delete(UserId);
      this.OfflineRemovalMeta.delete(UserId);
    }
    return List;
  }

  ClearOfflineRemoval(ToUserId, FromUserId) {
    const Queue = this.OfflineFriendRemovals.get(ToUserId);
    if (!Queue) return;
    const Filtered = Queue.filter((Id) => Id !== FromUserId);
    if (Filtered.length === 0) {
      this.OfflineFriendRemovals.delete(ToUserId);
      this.OfflineRemovalMeta.delete(ToUserId);
    } else if (Filtered.length !== Queue.length) {
      this.OfflineFriendRemovals.set(ToUserId, Filtered);
    }
  }

  ClearPendingFriendEventsBetween(UserA, UserB) {
    const CleanMap = (MapObj, MetaObj, OwnerId, TargetId) => {
      const List = MapObj.get(OwnerId);
      if (!List) return;
      const Filtered = List.filter((Item) => Item.UserId !== TargetId);
      if (Filtered.length === 0) {
        MapObj.delete(OwnerId);
        MetaObj.delete(OwnerId);
      } else if (Filtered.length !== List.length) {
        MapObj.set(OwnerId, Filtered);
      }
    };
    CleanMap(this.OfflineFriendRequests, this.OfflineRequestMeta, UserA, UserB);
    CleanMap(this.OfflineFriendRequests, this.OfflineRequestMeta, UserB, UserA);
    CleanMap(this.OfflineFriendAccepts, this.OfflineAcceptMeta, UserA, UserB);
    CleanMap(this.OfflineFriendAccepts, this.OfflineAcceptMeta, UserB, UserA);
  }

  PruneOfflineQueues(Now) {
    const PruneMap = (DataMap, MetaMap) => {
      for (const [UserId, UpdatedAt] of MetaMap.entries()) {
        if (Now - UpdatedAt > Constants.OfflineInboxTtlMs) {
          DataMap.delete(UserId);
          MetaMap.delete(UserId);
        }
      }
    };
    PruneMap(this.OfflineInbox, this.OfflineInboxMeta);
    PruneMap(this.OfflineFriendRequests, this.OfflineRequestMeta);
    PruneMap(this.OfflineFriendAccepts, this.OfflineAcceptMeta);
    PruneMap(this.OfflineFriendRemovals, this.OfflineRemovalMeta);
    for (const [UserId, Entry] of this.UserDirectory.entries()) {
      if (Now - Entry.UpdatedAt > Constants.OfflineInboxTtlMs) {
        this.UserDirectory.delete(UserId);
      }
    }
  }
}

module.exports = UserRepository;
