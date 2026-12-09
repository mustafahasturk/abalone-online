'use strict';

const crypto = require('crypto');
const Constants = require('../Domain/Constants');

const TransferTtlMs = 5 * 60 * 1000;
const MaxActiveTransfers = 200;
const MaxPayloadBytes = 450 * 1024;

class TransferService {
  constructor(Options = {}) {
    this.TtlMs = Options.TtlMs || TransferTtlMs;
    this.MaxEntries = Options.MaxEntries || MaxActiveTransfers;
    this.MaxMovedAccounts = Options.MaxMovedAccounts || 2000;
    this.Transfers = new Map();
    this.MovedAccounts = new Map();
  }

  GenerateCode() {
    const Alphabet = Constants.RoomCodeAlphabet;
    for (let Attempt = 0; Attempt < 12; Attempt++) {
      let Code = '';
      for (let Step = 0; Step < 6; Step++) {
        Code += Alphabet[crypto.randomInt(Alphabet.length)];
      }
      if (!this.Transfers.has(Code)) return Code;
    }
    return null;
  }

  NormalizeCode(RawCode) {
    if (typeof RawCode !== 'string') return '';
    return RawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }

  ValidateBundle(Bundle) {
    if (!Bundle || typeof Bundle !== 'object' || Array.isArray(Bundle)) return null;
    if (typeof Bundle.UserId !== 'string' || !Bundle.UserId.trim()) return null;

    let Serialized = '';
    try {
      Serialized = JSON.stringify(Bundle);
    } catch (_) {
      return null;
    }
    if (!Serialized || Buffer.byteLength(Serialized, 'utf8') > MaxPayloadBytes) {
      return null;
    }

    return JSON.parse(Serialized);
  }

  CreateTransfer(Bundle, Now = Date.now(), SourceMeta = {}) {
    this.PruneExpired(Now);
    const CleanBundle = this.ValidateBundle(Bundle);
    if (!CleanBundle) return { Ok: false, ErrorCode: 'TransferInvalidData' };

    if (this.Transfers.size >= this.MaxEntries) {
      const OldestCode = this.Transfers.keys().next().value;
      if (OldestCode !== undefined) this.Transfers.delete(OldestCode);
    }

    const Code = this.GenerateCode();
    if (!Code) return { Ok: false, ErrorCode: 'TransferFailed' };

    const ExpiresAt = Now + this.TtlMs;
    const SourceSocketId = typeof SourceMeta.SocketId === 'string' ? SourceMeta.SocketId : null;
    const SourceDeviceId = typeof SourceMeta.DeviceId === 'string' ? SourceMeta.DeviceId.slice(0, 64) : null;
    this.Transfers.set(Code, { Bundle: CleanBundle, ExpiresAt, SourceSocketId, SourceDeviceId });
    return { Ok: true, Code, ExpiresAt };
  }

  ClaimTransfer(RawCode, Now = Date.now(), ClaimerDeviceId = null) {
    this.PruneExpired(Now);
    const Code = this.NormalizeCode(RawCode);
    if (Code.length !== 6) return { Ok: false, ErrorCode: 'TransferNotFound' };

    const Entry = this.Transfers.get(Code);
    if (!Entry) return { Ok: false, ErrorCode: 'TransferNotFound' };

    this.Transfers.delete(Code);
    if (Entry.ExpiresAt <= Now) return { Ok: false, ErrorCode: 'TransferExpired' };

    const CleanClaimerId = typeof ClaimerDeviceId === 'string' ? ClaimerDeviceId.trim().slice(0, 64) : '';
    if (CleanClaimerId) {
      if (!this.MovedAccounts.has(Entry.Bundle.UserId) && this.MovedAccounts.size >= this.MaxMovedAccounts) {
        const OldestUserId = this.MovedAccounts.keys().next().value;
        if (OldestUserId !== undefined) this.MovedAccounts.delete(OldestUserId);
      }
      this.MovedAccounts.delete(Entry.Bundle.UserId);
      this.MovedAccounts.set(Entry.Bundle.UserId, CleanClaimerId);
    }

    return {
      Ok: true,
      Bundle: Entry.Bundle,
      SourceSocketId: Entry.SourceSocketId,
      SourceDeviceId: Entry.SourceDeviceId
    };
  }

  IsAccountMovedForDevice(UserId, DeviceId) {
    if (!UserId || !DeviceId) return false;
    const OwnerDeviceId = this.MovedAccounts.get(UserId);
    if (!OwnerDeviceId) return false;
    return OwnerDeviceId !== String(DeviceId).trim().slice(0, 64);
  }

  PruneExpired(Now = Date.now()) {
    for (const [Code, Entry] of this.Transfers.entries()) {
      if (Entry.ExpiresAt <= Now) {
        this.Transfers.delete(Code);
      }
    }
  }
}

module.exports = TransferService;
