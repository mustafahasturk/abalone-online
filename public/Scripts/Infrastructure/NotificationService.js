(function (Root) {
  'use strict';

  class NotificationService {
    constructor(Storage, Sound, I18n) {
      this.Storage = Storage;
      this.Sound = Sound;
      this.I18n = I18n;
      this.Timer = null;
      this.CurrentAction = null;
      this.Bound = false;
    }

    IsSupported() {
      return typeof Root.Notification !== 'undefined';
    }

    GetPermissionState() {
      if (typeof Root.Notification === 'undefined') return 'unsupported';
      return Root.Notification.permission;
    }

    async ShowSystemNotification(Title, Body, Url = '/', Tag = 'abalone-notice') {
      const Options = {
        body: Body || '',
        icon: '/icons/icon-192.png',
        badge: '/icons/icon-192.png',
        tag: Tag || 'abalone-notice',
        renotify: true,
        data: { Url: Url || '/' }
      };

      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          const Reg = await navigator.serviceWorker.ready;
          if (Reg && typeof Reg.showNotification === 'function') {
            await Reg.showNotification(Title || 'Abalone', Options);
            return;
          }
        } catch (_) {}
      }

      if (typeof Root.Notification !== 'undefined') {
        try {
          const SysNote = new Root.Notification(Title || 'Abalone', {
            body: Body || '',
            icon: '/icons/icon-192.png',
            tag: Tag || 'abalone-notice'
          });
          SysNote.onclick = () => {
            Root.focus();
            SysNote.close();
          };
        } catch (_) {}
      }
    }

    Notify({ Title, Body, AvatarHtml = '', OnClick = null, PlaySound = true, Url = '/', Tag = 'abalone-notice' }) {
      this.BindBannerEvents();
      if (PlaySound && this.Sound) {
        this.Sound.Play('select');
      }

      const Banner = document.getElementById('AppNotice');
      if (Banner) {
        document.getElementById('NoticeAvatar').innerHTML = AvatarHtml;
        document.getElementById('NoticeTitle').textContent = Title || 'Abalone';
        document.getElementById('NoticeBody').textContent = Body || '';
        this.CurrentAction = typeof OnClick === 'function' ? OnClick : null;
        Banner.classList.toggle('clickable', Boolean(this.CurrentAction));
        Banner.classList.remove('hidden');

        clearTimeout(this.Timer);
        this.Timer = setTimeout(() => this.Dismiss(), 4600);
      }

      const Backgrounded = document.hidden || (typeof document.hasFocus === 'function' && !document.hasFocus());
      if (this.IsDesktopEnabled() && Backgrounded) {
        this.ShowSystemNotification(Title, Body, Url, Tag);
      }
    }

    IsDesktopEnabled() {
      return this.IsSupported()
        && Root.Notification.permission === 'granted'
        && this.Storage.Get('AbaloneDesktopNotify', 'false') === 'true';
    }

    ShouldShowChatPrompt() {
      return this.IsSupported()
        && this.GetPermissionState() === 'default'
        && this.Storage.Get('AbaloneNotifyPromptDismissed', 'false') !== 'true';
    }

    DismissChatPrompt() {
      this.Storage.Set('AbaloneNotifyPromptDismissed', 'true');
    }

    GetButtonLabel() {
      if (this.GetPermissionState() === 'denied') {
        return this.I18n.Translate('NotifyBlocked');
      }
      return this.I18n.Translate(this.IsDesktopEnabled() ? 'NotifyOn' : 'NotifyOff');
    }

    async ToggleDesktopNotifications() {
      if (!this.IsSupported()) {
        return { Enabled: false, Status: 'unsupported' };
      }

      if (this.IsDesktopEnabled()) {
        this.Storage.Set('AbaloneDesktopNotify', 'false');
        return { Enabled: false, Status: 'off' };
      }

      let Perm = this.GetPermissionState();
      if (Perm === 'default') {
        try {
          Perm = await new Promise((Resolve) => {
            const Result = Root.Notification.requestPermission((CallbackPerm) => Resolve(CallbackPerm));
            if (Result && typeof Result.then === 'function') {
              Result.then(Resolve, () => Resolve('denied'));
            }
          });
        } catch (_) {
          Perm = 'denied';
        }
      }

      if (Perm === 'granted') {
        this.Storage.Set('AbaloneDesktopNotify', 'true');
        return { Enabled: true, Status: 'granted' };
      }

      this.Storage.Set('AbaloneDesktopNotify', 'false');
      return { Enabled: false, Status: 'denied' };
    }

    IsPushSupported() {
      return typeof navigator !== 'undefined'
        && 'serviceWorker' in navigator
        && typeof Root.PushManager !== 'undefined';
    }

    UrlBase64ToUint8Array(Base64Url) {
      const Padding = '='.repeat((4 - (Base64Url.length % 4)) % 4);
      const Base64 = (Base64Url + Padding).replace(/-/g, '+').replace(/_/g, '/');
      const Raw = atob(Base64);
      const Bytes = new Uint8Array(Raw.length);
      for (let Idx = 0; Idx < Raw.length; Idx++) {
        Bytes[Idx] = Raw.charCodeAt(Idx);
      }
      return Bytes;
    }

    ApplicationKeysMatch(KeyBuffer, ExpectedBase64Url) {
      if (!KeyBuffer || !ExpectedBase64Url) return false;
      try {
        const Current = new Uint8Array(KeyBuffer);
        const Expected = this.UrlBase64ToUint8Array(ExpectedBase64Url);
        if (Current.length !== Expected.length) return false;
        for (let Idx = 0; Idx < Current.length; Idx++) {
          if (Current[Idx] !== Expected[Idx]) return false;
        }
        return true;
      } catch (_) {
        return false;
      }
    }

    async SyncPushSubscription(OnlineGateway) {
      if (!this.IsDesktopEnabled() || !this.IsPushSupported()) return false;
      if (!OnlineGateway || OnlineGateway.Mode !== 'socket' || !OnlineGateway.VapidPublicKey) return false;

      try {
        const Reg = await navigator.serviceWorker.ready;
        if (!Reg || !Reg.pushManager) return false;

        let Sub = await Reg.pushManager.getSubscription();
        if (Sub && Sub.options && Sub.options.applicationServerKey) {
          if (!this.ApplicationKeysMatch(Sub.options.applicationServerKey, OnlineGateway.VapidPublicKey)) {
            await OnlineGateway.RemovePushSubscription(Sub.endpoint);
            await Sub.unsubscribe().catch(() => {});
            Sub = null;
          }
        }

        if (!Sub) {
          Sub = await Reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: this.UrlBase64ToUint8Array(OnlineGateway.VapidPublicKey)
          });
        }

        if (Sub && typeof Sub.toJSON === 'function') {
          const Res = await OnlineGateway.SavePushSubscription(Sub.toJSON(), this.I18n.GetLocale());
          return Boolean(Res && Res.Ok);
        }
      } catch (_) {}
      return false;
    }

    async UnsubscribePush(OnlineGateway) {
      if (!this.IsPushSupported()) return;
      try {
        const Reg = await navigator.serviceWorker.ready;
        if (!Reg || !Reg.pushManager) return;
        const Sub = await Reg.pushManager.getSubscription();
        if (Sub) {
          if (OnlineGateway && OnlineGateway.Mode === 'socket') {
            await OnlineGateway.RemovePushSubscription(Sub.endpoint);
          }
          await Sub.unsubscribe().catch(() => {});
        }
      } catch (_) {}
    }

    BindBannerEvents() {
      if (this.Bound) return;
      const Banner = document.getElementById('AppNotice');
      const CloseBtn = document.getElementById('BtnCloseNotice');
      if (!Banner) return;

      this.Bound = true;
      Banner.addEventListener('click', (Ev) => {
        if (Ev.target.closest('#BtnCloseNotice')) {
          this.Dismiss();
          return;
        }
        const Handler = this.CurrentAction;
        this.Dismiss();
        if (typeof Handler === 'function') Handler();
      });

      if (CloseBtn) {
        CloseBtn.addEventListener('click', (Ev) => {
          Ev.stopPropagation();
          this.Dismiss();
        });
      }
    }

    Dismiss() {
      const Banner = document.getElementById('AppNotice');
      if (Banner) Banner.classList.add('hidden');
      this.CurrentAction = null;
      clearTimeout(this.Timer);
    }
  }

  Root.NotificationService = NotificationService;
})(typeof self !== 'undefined' ? self : this);
