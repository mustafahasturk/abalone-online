'use strict';

class MatchmakingService {
  constructor() {
    this.Queue = [];
  }

  Cancel(SocketId) {
    const Index = this.Queue.findIndex((Item) => Item.SocketId === SocketId);
    if (Index !== -1) this.Queue.splice(Index, 1);
  }

  EnqueueOrMatch(Candidate, IsSocketAlive) {
    this.Cancel(Candidate.SocketId);

    for (let Index = 0; Index < this.Queue.length; Index++) {
      const Waiting = this.Queue[Index];
      if (!IsSocketAlive(Waiting.SocketId)) {
        this.Queue.splice(Index, 1);
        Index--;
        continue;
      }
      if (Waiting.SocketId !== Candidate.SocketId && Waiting.TimeControl === Candidate.TimeControl) {
        return this.Queue.splice(Index, 1)[0];
      }
    }

    this.Queue.push(Candidate);
    return null;
  }

  GetQueueSize() {
    return this.Queue.length;
  }
}

module.exports = MatchmakingService;
