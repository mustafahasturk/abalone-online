'use strict';

class PushRepository {
  constructor(MaxUsers = 5000, MaxDevicesPerUser = 5) {
    this.MaxUsers = MaxUsers;
    this.MaxDevicesPerUser = MaxDevicesPerUser;
    this.SubscriptionsByUser = new Map();
    this.EndpointToUser = new Map();
  }

  IsValidSubscription(Subscription) {
    if (!Subscription || typeof Subscription !== 'object') return false;
    if (typeof Subscription.endpoint !== 'string') return false;
    if (!/^https:\/\//i.test(Subscription.endpoint) || Subscription.endpoint.length > 2048) return false;
    const Keys = Subscription.keys;
    if (!Keys || typeof Keys !== 'object') return false;
    if (typeof Keys.p256dh !== 'string' || !Keys.p256dh || Keys.p256dh.length > 512) return false;
    if (typeof Keys.auth !== 'string' || !Keys.auth || Keys.auth.length > 256) return false;
    return true;
  }

  SaveSubscription(UserId, Subscription, Locale = 'en') {
    if (!UserId || typeof UserId !== 'string' || !this.IsValidSubscription(Subscription)) {
      return false;
    }

    const CleanUserId = UserId.slice(0, 40);
    const CleanLocale = Locale === 'tr' ? 'tr' : 'en';
    const CleanSub = {
      endpoint: Subscription.endpoint,
      expirationTime: Subscription.expirationTime || null,
      keys: {
        p256dh: Subscription.keys.p256dh,
        auth: Subscription.keys.auth
      }
    };

    const PreviousOwner = this.EndpointToUser.get(CleanSub.endpoint);
    if (PreviousOwner && PreviousOwner !== CleanUserId) {
      this.RemoveSubscription(PreviousOwner, CleanSub.endpoint);
    }

    let DeviceMap = this.SubscriptionsByUser.get(CleanUserId);
    if (!DeviceMap) {
      if (this.SubscriptionsByUser.size >= this.MaxUsers) {
        const OldestUserId = this.SubscriptionsByUser.keys().next().value;
        if (OldestUserId !== undefined) this.DeleteUser(OldestUserId);
      }
      DeviceMap = new Map();
      this.SubscriptionsByUser.set(CleanUserId, DeviceMap);
    }

    if (!DeviceMap.has(CleanSub.endpoint) && DeviceMap.size >= this.MaxDevicesPerUser) {
      const OldestEndpoint = DeviceMap.keys().next().value;
      if (OldestEndpoint !== undefined) {
        DeviceMap.delete(OldestEndpoint);
        this.EndpointToUser.delete(OldestEndpoint);
      }
    }

    DeviceMap.delete(CleanSub.endpoint);
    DeviceMap.set(CleanSub.endpoint, {
      Subscription: CleanSub,
      Locale: CleanLocale,
      UpdatedAt: Date.now()
    });
    this.EndpointToUser.set(CleanSub.endpoint, CleanUserId);
    return true;
  }

  RemoveSubscription(UserId, Endpoint) {
    if (!UserId || !Endpoint) return false;
    const DeviceMap = this.SubscriptionsByUser.get(UserId);
    if (!DeviceMap) return false;

    const Removed = DeviceMap.delete(Endpoint);
    if (this.EndpointToUser.get(Endpoint) === UserId) {
      this.EndpointToUser.delete(Endpoint);
    }
    if (DeviceMap.size === 0) {
      this.SubscriptionsByUser.delete(UserId);
    }
    return Removed;
  }

  RemoveEndpoint(Endpoint) {
    if (!Endpoint) return false;
    const OwnerId = this.EndpointToUser.get(Endpoint);
    if (!OwnerId) return false;
    return this.RemoveSubscription(OwnerId, Endpoint);
  }

  DeleteUser(UserId) {
    const DeviceMap = this.SubscriptionsByUser.get(UserId);
    if (!DeviceMap) return;
    for (const Endpoint of DeviceMap.keys()) {
      if (this.EndpointToUser.get(Endpoint) === UserId) {
        this.EndpointToUser.delete(Endpoint);
      }
    }
    this.SubscriptionsByUser.delete(UserId);
  }

  GetByUserId(UserId) {
    const DeviceMap = this.SubscriptionsByUser.get(UserId);
    return DeviceMap ? Array.from(DeviceMap.values()) : [];
  }

  CountUsers() {
    return this.SubscriptionsByUser.size;
  }
}

module.exports = PushRepository;
