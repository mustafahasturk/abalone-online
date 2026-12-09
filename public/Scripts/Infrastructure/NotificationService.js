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
      this.PushSynced = false;
    }

    IsSupported() {
      return typeof Root.Notification !== 'undefined';
    }

    IsIosDevice() {
      if (typeof navigator === 'undefined') return false;
      const Ua = String(navigator.userAgent || '');
      if (/iphone|ipad|ipod/i.test(Ua)) return true;
      return navigator.platform === 'MacIntel' && Number(navigator.maxTouchPoints || 0) > 1;
    }

    IsStandalonePwa() {
      try {
        if (Root.matchMedia && Root.matchMedia('(display-mode: standalone)').matches) return true;
      } catch (_) {}
      return typeof navigator !== 'undefined' && navigator.standalone === true;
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
      if (this.IsDesktopEnabled() && Backgrounded && !(this.PushSynced && document.hidden)) {
        this.ShowSystemNotification(Title, Body, Url, Tag);
      }
    }

    IsDesktopEnabled() {
      return this.IsSupported()
        && Root.Notification.permission === 'granted'
        && this.Storage.Get('AbaloneDesktopNotify', 'false') === 'true';
    }

    GetRawPromptMode() {
      if (this.IsDesktopEnabled()) return null;
      if (this.IsIosDevice() && !this.IsStandalonePwa()) return 'ios-browser';
      if (!this.IsSupported()) return 'unsupported';
      const Perm = this.GetPermissionState();
      if (Perm === 'denied') return 'denied';
      if (Perm === 'granted') return 'app-off';
      return 'default';
    }

    GetPromptState() {
      const Mode = this.GetRawPromptMode();
      if (!Mode || Mode === 'unsupported') {
        return { Visible: false, Mode: Mode || null };
      }
      const Snooze = this.Storage.GetJson('AbaloneNotifySnooze', null);
      if (Snooze && Snooze.Mode === Mode && Number(Snooze.Until) > Date.now()) {
        return { Visible: false, Mode, Snoozed: true };
      }
      return { Visible: true, Mode };
    }

    ShouldShowChatPrompt() {
      return this.GetPromptState().Visible;
    }

    DismissChatPrompt(Mode = null) {
      const ActiveMode = Mode || this.GetRawPromptMode() || 'default';
      const Days = (ActiveMode === 'ios-browser' || ActiveMode === 'denied') ? 7 : 3;
      this.Storage.SetJson('AbaloneNotifySnooze', {
        Mode: ActiveMode,
        Until: Date.now() + Days * 24 * 60 * 60 * 1000
      });
    }

    ClearPromptSnooze() {
      this.Storage.Remove('AbaloneNotifySnooze');
    }

    UpdatePromptBanner(Elements) {
      if (!Elements || !Elements.BannerEl) return;
      const State = this.GetPromptState();
      Elements.BannerEl.classList.toggle('hidden', !State.Visible);
      if (!State.Visible) return;

      const IsWarn = State.Mode === 'ios-browser' || State.Mode === 'denied';
      Elements.BannerEl.classList.toggle('warn', IsWarn);

      const TextKeys = {
        default: 'NotifyPromptDefault',
        'app-off': 'NotifyPromptAppOff',
        denied: 'NotifyPromptDenied',
        'ios-browser': 'NotifyPromptIosBrowser'
      };
      if (Elements.TextEl) {
        Elements.TextEl.textContent = this.I18n.Translate(TextKeys[State.Mode] || 'NotifyPromptDefault');
      }

      if (Elements.ActionBtn) {
        const ShowAction = State.Mode !== 'ios-browser';
        Elements.ActionBtn.classList.toggle('hidden', !ShowAction);
        if (ShowAction) {
          Elements.ActionBtn.textContent = this.I18n.Translate(
            State.Mode === 'denied' ? 'CheckAgainBtn' : 'EnableBtn'
          );
        }
      }

      if (Elements.DismissBtn) {
        const DismissKey = State.Mode === 'ios-browser'
          ? 'GotItBtn'
          : (State.Mode === 'denied' ? 'Close' : 'LaterBtn');
        Elements.DismissBtn.textContent = this.I18n.Translate(DismissKey);
      }
    }

    BindPromptBanner(Elements, Handlers = {}) {
      if (!Elements || !Elements.BannerEl) return;
      if (Elements.ActionBtn) {
        Elements.ActionBtn.addEventListener('click', async () => {
          const Mode = this.GetRawPromptMode();
          if (typeof Handlers.OnAction === 'function') {
            await Handlers.OnAction(Mode);
          }
        });
      }
      if (Elements.DismissBtn) {
        Elements.DismissBtn.addEventListener('click', () => {
          const Mode = this.GetRawPromptMode();
          this.DismissChatPrompt(Mode);
          if (typeof Handlers.OnDismiss === 'function') {
            Handlers.OnDismiss(Mode);
          }
        });
      }
    }

    GetButtonLabel() {
      if (this.GetPermissionState() === 'denied') {
        return this.I18n.Translate('NotifyBlocked');
      }
      return this.I18n.Translate(this.IsDesktopEnabled() ? 'NotifyOn' : 'NotifyOff');
    }

    async ToggleDesktopNotifications() {
      if (!this.IsSupported()) {
        const Status = (this.IsIosDevice() && !this.IsStandalonePwa()) ? 'ios-browser' : 'unsupported';
        return { Enabled: false, Status };
      }

      this.ClearPromptSnooze();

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
      const HasPushManager = typeof Root.PushManager !== 'undefined'
        || (typeof ServiceWorkerRegistration !== 'undefined' && 'pushManager' in ServiceWorkerRegistration.prototype);
      return typeof navigator !== 'undefined'
        && 'serviceWorker' in navigator
        && HasPushManager;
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

    async SyncPushSubscription(OnlineGateway, UserId = null) {
      if (!this.IsDesktopEnabled() || !this.IsPushSupported()) {
        this.PushSynced = false;
        return false;
      }
      if (!OnlineGateway || OnlineGateway.Mode !== 'socket') {
        this.PushSynced = false;
        return false;
      }

      const VapidKey = await OnlineGateway.FetchVapidPublicKey();
      if (!VapidKey) {
        this.PushSynced = false;
        return false;
      }

      try {
        const Reg = await navigator.serviceWorker.ready;
        if (!Reg || !Reg.pushManager) {
          this.PushSynced = false;
          return false;
        }

        let Sub = await Reg.pushManager.getSubscription();
        if (Sub && Sub.options && Sub.options.applicationServerKey) {
          if (!this.ApplicationKeysMatch(Sub.options.applicationServerKey, VapidKey)) {
            await OnlineGateway.RemovePushSubscription(Sub.endpoint);
            await Sub.unsubscribe().catch(() => {});
            Sub = null;
          }
        }

        if (!Sub) {
          Sub = await Reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: this.UrlBase64ToUint8Array(VapidKey)
          });
        }

        if (Sub && typeof Sub.toJSON === 'function') {
          const Res = await OnlineGateway.SavePushSubscription(Sub.toJSON(), this.I18n.GetLocale(), UserId);
          this.PushSynced = Boolean(Res && Res.Ok);
          return this.PushSynced;
        }
      } catch (_) {}
      this.PushSynced = false;
      return false;
    }

    async UnsubscribePush(OnlineGateway) {
      this.PushSynced = false;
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
