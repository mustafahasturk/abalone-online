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
