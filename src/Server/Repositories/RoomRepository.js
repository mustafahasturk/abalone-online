'use strict';

const Constants = require('../Domain/Constants');

class RoomRepository {
  constructor() {
    this.Rooms = new Map();
  }

  GenerateCode() {
    let Code = '';
    for (let Index = 0; Index < 6; Index++) {
      const Pick = Math.floor(Math.random() * Constants.RoomCodeAlphabet.length);
      Code += Constants.RoomCodeAlphabet[Pick];
    }
    return this.Rooms.has(Code) ? this.GenerateCode() : Code;
  }

  Save(Room) {
    if (!this.Rooms.has(Room.Code) && this.Rooms.size >= Constants.MaxRooms) {
      this.PruneExpired(Date.now());
      if (this.Rooms.size >= Constants.MaxRooms) {
        let OldestFinishedCode = null;
        let OldestFinishedTs = Infinity;
        let OldestCode = null;
        let OldestTs = Infinity;

        for (const [Code, Entry] of this.Rooms.entries()) {
          if (Entry.State && Entry.State.Winner && Entry.LastActivity < OldestFinishedTs) {
            OldestFinishedTs = Entry.LastActivity;
            OldestFinishedCode = Code;
          }
          if (Entry.LastActivity < OldestTs) {
            OldestTs = Entry.LastActivity;
            OldestCode = Code;
          }
        }
        const EvictCode = OldestFinishedCode || OldestCode;
        if (EvictCode) this.Rooms.delete(EvictCode);
      }
    }

    this.Rooms.set(Room.Code, Room);
    return Room;
  }

  FindByCode(Code) {
    if (!Code) return null;
    return this.Rooms.get(String(Code).trim().toUpperCase()) || null;
  }

  Delete(Code) {
    this.Rooms.delete(Code);
  }

  GetAll() {
    return this.Rooms.values();
  }

  Count() {
    return this.Rooms.size;
  }

  PruneExpired(Now) {
    for (const [Code, Room] of this.Rooms.entries()) {
      const IdleAge = Now - Room.LastActivity;
      const IsFinishedExpired = Boolean(Room.State && Room.State.Winner) && IdleAge > Constants.FinishedRoomTimeoutMs;
      const IsIdleExpired = IdleAge > Constants.RoomIdleTimeoutMs;
      if (IsFinishedExpired || IsIdleExpired) {
        this.Rooms.delete(Code);
      }
    }
  }
}

module.exports = RoomRepository;
