(function (Root) {
  'use strict';

  class RouterService {
    constructor(OnRouteChange) {
      this.OnRouteChange = OnRouteChange;
    }

    Init() {
      document.addEventListener('click', (Event) => {
        const Link = Event.target.closest('a[data-route]');
        if (!Link) return;
        Event.preventDefault();
        this.Navigate(Link.dataset.route);
      });
      Root.addEventListener('popstate', () => {
        this.OnRouteChange(this.ParsePath(location.pathname), location.pathname);
      });
    }

    ParsePath(Pathname) {
      if (Pathname === '/play') return { View: 'mobilePlayHub' };
      if (Pathname === '/play/online') return { View: 'playSetup', PlayMode: 'online' };
      if (Pathname === '/play/bots') return { View: 'playSetup', PlayMode: 'bots' };
      if (Pathname === '/play/room') return { View: 'playSetup', PlayMode: 'room' };
      if (Pathname === '/play/local') return { View: 'playSetup', PlayMode: 'local' };
      if (Pathname === '/friends') return { View: 'friends' };
      if (Pathname === '/messages') return { View: 'messages' };
      if (Pathname === '/history') return { View: 'history' };
      if (Pathname === '/settings') return { View: 'settings' };
      if (Pathname.startsWith('/game/')) return { View: 'game' };
      return { View: 'home' };
    }

    Navigate(Path, Push = true) {
      if (Push && location.pathname !== Path) {
        try {
          history.pushState({}, '', Path);
        } catch (_) {}
      }
      this.OnRouteChange(this.ParsePath(Path), Path);
    }
  }

  Root.RouterService = RouterService;
})(typeof self !== 'undefined' ? self : this);
