'use strict';

const Constants = require('../Domain/Constants');

class GroupRepository {
  constructor() {
    this.Groups = new Map();
    this.OfflineGroupEvents = new Map();
    this.OfflineGroupEventMeta = new Map();
    this.OfflineGroupMessages = new Map();
    this.OfflineGroupMsgMeta = new Map();
  }

  Save(Group) {
    if (!Group || !Group.GroupId) return null;
    if (!this.Groups.has(Group.GroupId) && this.Groups.size >= Constants.MaxGroups) {
      this.PruneExpired(Date.now());
      if (this.Groups.size >= Constants.MaxGroups) {
        const OldestId = this.Groups.keys().next().value;
        if (OldestId !== undefined) this.Groups.delete(OldestId);
      }
    }
    Group.UpdatedAt = Date.now();
    this.Groups.delete(Group.GroupId);
    this.Groups.set(Group.GroupId, Group);
    return Group;
  }

  FindById(GroupId) {
    if (!GroupId || typeof GroupId !== 'string') return null;
    return this.Groups.get(GroupId) || null;
  }

  Delete(GroupId) {
    this.Groups.delete(GroupId);
  }

  EnqueueGroupEvent(ToUserId, EventPayload) {
    if (!ToUserId || !EventPayload || !EventPayload.GroupId) return;
    const Queue = (this.OfflineGroupEvents.get(ToUserId) || [])
      .filter((Item) => Item.GroupId !== EventPayload.GroupId);
    Queue.push(EventPayload);
    while (Queue.length > Constants.MaxOfflineGroupEvents) {
      Queue.shift();
    }
    this.OfflineGroupEvents.delete(ToUserId);
    this.OfflineGroupEvents.set(ToUserId, Queue);
    this.OfflineGroupEventMeta.set(ToUserId, Date.now());
  }

  DrainGroupEvents(UserId) {
    const List = this.OfflineGroupEvents.get(UserId) || [];
    if (List.length > 0) {
      this.OfflineGroupEvents.delete(UserId);
      this.OfflineGroupEventMeta.delete(UserId);
    }
    return List;
  }

  EnqueueGroupMessage(ToUserId, Payload) {
    if (!ToUserId || !Payload) return;
    if (!this.OfflineGroupMessages.has(ToUserId) && this.OfflineGroupMessages.size >= Constants.MaxOfflineInboxUsers) {
      const OldestUserId = this.OfflineGroupMessages.keys().next().value;
      if (OldestUserId !== undefined) {
        this.OfflineGroupMessages.delete(OldestUserId);
        this.OfflineGroupMsgMeta.delete(OldestUserId);
      }
    }

    const Queue = this.OfflineGroupMessages.get(ToUserId) || [];
    Queue.push(Payload);

    let MediaCount = Queue.filter((Item) => Boolean(Item.Message && (Item.Message.Image || Item.Message.Audio))).length;
    while (MediaCount > Constants.MaxOfflineImagesPerUser) {
      const OldestMediaIdx = Queue.findIndex((Item) => Boolean(Item.Message && (Item.Message.Image || Item.Message.Audio)));
      if (OldestMediaIdx === -1) break;
      if (Queue[OldestMediaIdx].Message.Text) {
        Queue[OldestMediaIdx] = {
          ...Queue[OldestMediaIdx],
          Message: { ...Queue[OldestMediaIdx].Message, Image: null, Audio: null, AudioDuration: 0 }
        };
      } else {
        Queue.splice(OldestMediaIdx, 1);
      }
      MediaCount--;
    }

    while (Queue.length > Constants.MaxOfflineMessages) {
      Queue.shift();
    }

    this.OfflineGroupMessages.delete(ToUserId);
    this.OfflineGroupMessages.set(ToUserId, Queue);
    this.OfflineGroupMsgMeta.set(ToUserId, Date.now());
  }

  DrainGroupMessages(UserId) {
    const List = this.OfflineGroupMessages.get(UserId) || [];
    if (List.length > 0) {
      this.OfflineGroupMessages.delete(UserId);
      this.OfflineGroupMsgMeta.delete(UserId);
    }
    return List;
  }

  PruneExpired(Now) {
    const PruneMap = (DataMap, MetaMap) => {
      for (const [Key, UpdatedAt] of MetaMap.entries()) {
        if (Now - UpdatedAt > Constants.OfflineInboxTtlMs) {
          DataMap.delete(Key);
          MetaMap.delete(Key);
        }
      }
    };
    PruneMap(this.OfflineGroupEvents, this.OfflineGroupEventMeta);
    PruneMap(this.OfflineGroupMessages, this.OfflineGroupMsgMeta);
    for (const [GroupId, Group] of this.Groups.entries()) {
      if (Now - (Group.UpdatedAt || 0) > Constants.OfflineInboxTtlMs) {
        this.Groups.delete(GroupId);
      }
    }
  }
}

module.exports = GroupRepository;
