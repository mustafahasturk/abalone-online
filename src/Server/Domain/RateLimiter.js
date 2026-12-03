'use strict';

class RateLimiter {
  constructor() {
    this.Buckets = new Map();
  }

  Allow(SocketId, Bucket, Limit, WindowMs) {
    if (!SocketId) return true;
    const Now = Date.now();
    const Key = `${SocketId}:${Bucket}`;
    const Hits = this.Buckets.get(Key) || [];
    const Recent = Hits.filter((Timestamp) => Now - Timestamp < WindowMs);

    if (Recent.length >= Limit) {
      this.Buckets.set(Key, Recent);
      return false;
    }

    Recent.push(Now);
    this.Buckets.set(Key, Recent);
    return true;
  }

  ClearSocket(SocketId) {
    if (!SocketId) return;
    const Prefix = `${SocketId}:`;
    for (const Key of this.Buckets.keys()) {
      if (Key.startsWith(Prefix)) {
        this.Buckets.delete(Key);
      }
    }
  }
}

module.exports = RateLimiter;
