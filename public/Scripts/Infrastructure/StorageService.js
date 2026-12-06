(function (Root) {
  'use strict';

  class StorageService {
    Get(Key, Fallback = null) {
      try {
        const Value = localStorage.getItem(Key);
        return Value !== null ? Value : Fallback;
      } catch (_) {
        return Fallback;
      }
    }

    Set(Key, Value) {
      try {
        localStorage.setItem(Key, String(Value));
      } catch (_) {}
    }

    Remove(Key) {
      try {
        localStorage.removeItem(Key);
      } catch (_) {}
    }

    GetJson(Key, Fallback) {
      try {
        const Raw = localStorage.getItem(Key);
        return Raw ? JSON.parse(Raw) : Fallback;
      } catch (_) {
        return Fallback;
      }
    }

    SetJson(Key, Data) {
      try {
        localStorage.setItem(Key, JSON.stringify(Data));
        return true;
      } catch (_) {
        return false;
      }
    }
  }

  Root.StorageService = StorageService;
})(typeof self !== 'undefined' ? self : this);
