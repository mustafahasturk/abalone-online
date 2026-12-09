(function (Root) {
  'use strict';

  const Engine = Root.AbaloneEngine;
  const Social = Root.AbaloneSocial;

  class AppBootstrap {
    constructor() {
      this.Storage = new Root.StorageService();
      this.I18n = new Root.I18nService(this.Storage);
      this.Sound = new Root.SoundService(this.Storage);
      this.Notify = new Root.NotificationService(this.Storage, this.Sound, this.I18n);
      this.Media = new Root.MediaService();
      this.Store = new Social.SocialStore(this.Storage, this.Media);
      this.ToastTimer = null;
      this.LastPingMs = null;
      this.IsConnected = false;
      this.PendingChallenge = null;
      this.PendingRematch = null;
      this.PendingConfirmCallback = null;
      this.PendingFriendInvite = null;
      this.DeferredInstallPrompt = null;

      this.Online = new Root.OnlineGateway(this.Storage, {
        OnModeChange: (Mode) => this.UpdateOnlineModeLabel(Mode),
        OnRegistered: () => {
          this.SocialView.RefreshActiveUsers();
          if (this.Store.Friends.length > 0 || this.Store.Groups.length > 0) {
            this.SocialView.RefreshFriendsStatuses();
          }
          this.Notify.SyncPushSubscription(this.Online, this.Store.UserId);
        },
        OnConnectionStatus: (Connected, PingMs, ServerOffset) => this.OnConnectionStatus(Connected, PingMs, ServerOffset),
        OnServerStats: (Stats) => this.OnServerStats(Stats),
        OnRoomUpdate: (Room, IsReconnect) => {
          this.Game.HandleOnlineRoomUpdate(Room);
          if (IsReconnect && Room && Room.State && !Room.State.Winner) {
            this.ShowToast(this.I18n.Translate('ToastReconnectedToGame'));
          }
        },
        OnChatMessage: (Msg) => {
          this.GameView.AppendChatMessage(Msg);
          if (Msg && !Msg.System && Msg.Color !== this.Game.MyColor) {
            const GameHidden = this.El('GameView').classList.contains('hidden');
            if (document.hidden || GameHidden) {
              const OppColor = this.Game.MyColor === Engine.Black ? Engine.White : Engine.Black;
              const OppPlayer = this.Game.OnlineRoom && this.Game.OnlineRoom.Players[OppColor];
              const Avatar = OppPlayer ? Social.RenderAvatarHtml(OppPlayer.Avatar, Msg.Username, 'sm') : '';
              const BodyText = Msg.Text
                ? `${Msg.Username}: ${Msg.Text}`
                : `${Msg.Username}: ${this.I18n.Translate('PhotoLabel')}`;
              const RoomCode = this.Game.OnlineRoom ? this.Game.OnlineRoom.Code : '';
              this.Notify.Notify({
                Title: this.I18n.Translate('RoomChatNotifyTitle'),
                Body: BodyText,
                AvatarHtml: Avatar,
                Url: RoomCode ? `/game/${RoomCode}` : '/',
                Tag: RoomCode ? `abalone-room-${RoomCode}` : 'abalone-room-chat',
                OnClick: () => {
                  if (this.Game.OnlineRoom) this.ShowGameScreen(true);
                }
              });
            }
          }
        },
        OnRematchIncoming: (Data) => this.OnRematchIncoming(Data),
        OnRematchDeclined: ({ Username }) => this.OnRematchDeclined(Username),
        OnFriendRequest: ({ FromUser }) => this.OnFriendRequest(FromUser),
        OnFriendAccepted: ({ User }) => this.OnFriendAccepted(User),
        OnFriendRemoved: ({ UserId }) => this.OnFriendRemoved(UserId),
        OnFriendStatus: (Data) => this.OnFriendStatus(Data),
        OnDirectMessage: (Msg) => this.OnDirectMessage(Msg),
        OnDirectMessagesDelivered: ({ PeerId, MsgIds }) => this.OnDirectMessagesDelivered(PeerId, MsgIds),
        OnGroupSynced: ({ Group }) => this.OnGroupSynced(Group),
        OnGroupDeleted: ({ GroupId }) => this.OnGroupDeleted(GroupId),
        OnGroupMessage: (Payload) => this.OnGroupMessage(Payload),
        OnChallengeIncoming: (Data) => this.OnChallengeIncoming(Data),
        OnChallengeDeclined: ({ Username }) => this.ShowToast(this.I18n.Translate('ToastChallengeDeclined', { Name: Username || '' })),
        OnAccountTransferredOut: () => this.HandleAccountTransferredOut()
      });

      this.Online.SetUserProvider(() => this.Store.GetUserPayload());

      this.Router = new Root.RouterService((Route, Path) => this.HandleRouteChange(Route, Path));

      this.Game = new Root.GameController(this.Online, this.Store, this.Sound, this.I18n, {
        RenderGame: () => this.GameView.RenderAll(),
        UpdateHudOnly: () => this.GameView.UpdateHud(),
        UpdateClocksOnly: () => this.GameView.UpdateClocks(),
        ShowError: (ErrorCode) => this.ShowToast(this.I18n.TranslateError(ErrorCode)),
        OnGameStarted: (Mode, PushUrl) => this.OnGameStarted(Mode, PushUrl),
        OnOnlineRoomSynced: (Room, IsNewRoom, JustFinished) => this.OnOnlineRoomSynced(Room, IsNewRoom, JustFinished),
        OnGameFinished: (WinnerColor) => this.OnGameFinished(WinnerColor)
      });

      this.Renderer = new Root.BoardRenderer(
        this.El('AbaloneBoard'),
        this.El('LobbyPreviewBoard'),
        this.Game
      );

      this.SocialView = new Root.SocialView(
        this.Store,
        this.I18n,
        this.Online,
        this.Router,
        this.Game,
        this.Media,
        this.Notify,
        {
          ShowToast: (Msg) => this.ShowToast(Msg),
          RequireProfile: (Action) => this.RequireProfile(Action),
          OpenReplay: (MatchEntry) => this.Game.OpenReplay(MatchEntry),
          OpenLightbox: (Src) => this.OpenImageLightbox(Src),
          OpenConfirmAction: (Config) => this.OpenConfirmAction(Config),
          ShareOrCopy: (Config) => this.ShareOrCopy(Config),
          ReturnToActiveGame: () => this.ShowGameScreen(true),
          SpectateMatch: (Code, TargetUserId) => this.SpectateMatch(Code, TargetUserId),
          UpdateNotifyPrompts: () => this.UpdateAllNotifyPrompts()
        }
      );

      this.GameView = new Root.GameView(
        this.Game,
        this.Renderer,
        this.Store,
        this.I18n,
        this.Online,
        this.Media,
        {
          ShowToast: (Msg) => this.ShowToast(Msg),
          RequireProfile: (Action) => this.RequireProfile(Action),
          ExitToHome: () => this.ExitGameToHome('/'),
          OpenNewGame: () => this.ExitGameToHome('/play/online'),
          OpenLightbox: (Src) => this.OpenImageLightbox(Src),
          OpenConfirmAction: (Config) => this.OpenConfirmAction(Config),
          ShareOrCopy: (Config) => this.ShareOrCopy(Config)
        }
      );
    }

    OpenConfirmAction({ Title, Desc, ConfirmText, Danger = true, OnConfirm }) {
      this.PendingConfirmCallback = typeof OnConfirm === 'function' ? OnConfirm : null;
      this.El('ConfirmActionTitle').textContent = Title || '';
      this.El('ConfirmActionDesc').textContent = Desc || '';
      const OkBtn = this.El('BtnConfirmActionOk');
      OkBtn.textContent = ConfirmText || this.I18n.Translate('Accept');
      OkBtn.className = Danger ? 'btn-danger' : 'btn-solid';
      this.El('ConfirmActionModal').classList.remove('hidden');
    }

    async ShareOrCopy({ Title, Text, Url, CopyToastKey }) {
      if (navigator.share) {
        try {
          await navigator.share({ title: Title || 'Abalone', text: Text || '', url: Url });
          return;
        } catch (Err) {
          if (Err && Err.name === 'AbortError') return;
        }
      }
      try {
        await navigator.clipboard.writeText(Url);
        this.ShowToast(this.I18n.Translate(CopyToastKey || 'ToastInviteCopied'));
      } catch (_) {
        this.ShowToast(Url);
      }
    }

    OpenImageLightbox(Src) {
      if (!Src || !this.Media.IsSafeImageDataUrl(Src)) return;
      const Box = this.El('ImageLightbox');
      const Img = this.El('LightboxImg');
      if (!Box || !Img) return;
      Img.src = Src;
      Box.classList.remove('hidden');
    }

    El(Id) {
      return document.getElementById(Id);
    }

    ShowToast(Message) {
      const Toast = this.El('Toast');
      Toast.textContent = Message;
      Toast.classList.remove('hidden');
      clearTimeout(this.ToastTimer);
      this.ToastTimer = setTimeout(() => Toast.classList.add('hidden'), 2600);
    }

    RequireProfile(Action) {
      if (this.Store.Username) {
        Action();
        return;
      }
      this.SocialView.OpenProfileModal(Action);
    }

    UpdateOnlineModeLabel(Mode) {
      const Label = this.El('OnlineStatsLabel');
      if (!Label) return;
      if (Mode === 'waking') {
        Label.textContent = this.I18n.Translate('WakingServer');
      } else {
        Label.textContent = this.I18n.Translate(Mode === 'socket' ? 'OnlineModeLabel' : 'P2pModeLabel');
      }
    }

    OnServerStats(Stats) {
      if (this.Online.Mode === 'socket' && this.El('OnlineStatsLabel')) {
        this.El('OnlineStatsLabel').textContent = this.I18n.Translate('OnlineStatsText', {
          Online: Stats.Online,
          Rooms: Stats.Rooms
        });
      }
      if (!this.El('ViewHome').classList.contains('hidden') || !this.El('ViewFriends').classList.contains('hidden')) {
        this.SocialView.RefreshActiveUsers();
      }
    }

    OnConnectionStatus(Connected, PingMs, ServerOffset = 0) {
      this.IsConnected = Connected;
      if (PingMs !== null) this.LastPingMs = PingMs;
      this.Game.SetConnectionState(Connected, ServerOffset);

      this.El('ConnDot').classList.toggle('online', Connected);
      this.El('HomeConnDot').classList.toggle('online', Connected);

      let SignalClass = 'signal-offline';
      if (Connected) {
        if (this.LastPingMs === null || this.LastPingMs < 130) SignalClass = 'signal-good';
        else if (this.LastPingMs < 300) SignalClass = 'signal-fair';
        else SignalClass = 'signal-poor';
      }
      ['MobileSignalBadge', 'PcSignalBadge'].forEach((Id) => {
        const Node = this.El(Id);
        if (!Node) return;
        Node.classList.remove('signal-good', 'signal-fair', 'signal-poor', 'signal-offline');
        Node.classList.add(SignalClass);
      });

      if (Connected && !this.Store.Username) {
        this.SocialView.RefreshActiveUsers();
      }
    }

    OnRematchIncoming(Data) {
      const InNewActiveMatch = this.Game.Mode === 'online' && this.Game.GameState && !this.Game.GameState.Winner &&
        this.Game.OnlineRoom && this.Game.OnlineRoom.Code !== Data.RoomCode;
      if (InNewActiveMatch) return;

      this.PendingRematch = Data;
      this.El('WinModal').classList.add('hidden');
      this.El('RematchFromAvatar').innerHTML = Social.RenderAvatarHtml(Data.FromUser.Avatar, Data.FromUser.Username, 'lg');
      const TimeLabel = Data.TimeControl > 0
        ? this.I18n.Translate('MinShort', { Min: Math.floor(Data.TimeControl / 60) })
        : this.I18n.Translate('Unlimited');
      const NameLabel = Data.FromUser.Tag ? `${Data.FromUser.Username} #${Data.FromUser.Tag}` : Data.FromUser.Username;
      const DescText = this.I18n.Translate('RematchDesc', {
        Name: NameLabel,
        Elo: Data.FromUser.Elo,
        Time: TimeLabel
      });
      this.El('RematchIncomingDesc').textContent = DescText;
      this.El('RematchIncomingModal').classList.remove('hidden');

      if (document.hidden) {
        this.Notify.Notify({
          Title: this.I18n.Translate('NotifyRematchTitle'),
          Body: DescText,
          AvatarHtml: Social.RenderAvatarHtml(Data.FromUser.Avatar, Data.FromUser.Username, 'sm'),
          Url: Data.RoomCode ? `/game/${Data.RoomCode}` : '/',
          Tag: 'abalone-rematch'
        });
      }
    }

    OnRematchDeclined(Username) {
      const Msg = this.I18n.Translate('ToastRematchDeclined', { Name: Username || '' });
      this.GameView.SetWinRematchStatus(Msg);
      this.ShowToast(Msg);
      this.El('BtnRematch').textContent = this.I18n.Translate('Rematch');
      this.El('BtnRematch').disabled = false;
    }

    OnFriendRequest(FromUser) {
      this.Store.AddFriendRequest(FromUser);
      this.SocialView.UpdateBadges();
      this.SocialView.RenderFriendsView();
      this.Notify.Notify({
        Title: this.I18n.Translate('IncomingRequests'),
        Body: this.I18n.Translate('ToastFriendReqReceived', { Name: FromUser.Username }),
        AvatarHtml: Social.RenderAvatarHtml(FromUser.Avatar, FromUser.Username, 'sm'),
        Url: '/friends',
        Tag: `abalone-req-${FromUser.UserId}`,
        OnClick: () => this.Router.Navigate('/friends')
      });
    }

    OnFriendAccepted(User) {
      this.Store.AddFriend(User);
      this.Store.RemoveFriendRequest(User.UserId);
      this.SocialView.UpdateBadges();
      this.SocialView.RenderFriendsView();
      this.SocialView.RenderHomeDashboard();
      this.SocialView.RenderDmThreads();
      this.Notify.Notify({
        Title: this.I18n.Translate('NavFriends'),
        Body: this.I18n.Translate('ToastFriendAccepted', { Name: User.Username }),
        AvatarHtml: Social.RenderAvatarHtml(User.Avatar, User.Username, 'sm'),
        Url: '/friends',
        Tag: `abalone-acc-${User.UserId}`,
        OnClick: () => this.Router.Navigate('/friends')
      });
    }

    OnFriendRemoved(UserId) {
      if (!UserId) return;
      this.Store.RemoveFriend(UserId);
      this.Store.RemoveFriendRequest(UserId);
      if (this.SocialView.ActiveDmPeerId === UserId) {
        this.SocialView.ResetDmPane();
      }
      this.SocialView.UpdateBadges();
      this.SocialView.RenderFriendsView();
      this.SocialView.RenderHomeDashboard();
      this.SocialView.RenderDmThreads();
    }

    OnDirectMessagesDelivered(PeerId, MsgIds) {
      if (this.Store.MarkDirectMessagesDelivered(PeerId, MsgIds)) {
        if (this.SocialView.ActiveDmPeerId === PeerId && !this.El('ViewMessages').classList.contains('hidden')) {
          this.SocialView.RenderDmConversation(PeerId, { ForceBottom: false });
        }
      }
    }

    OnGroupSynced(Group) {
      if (!Group) return;
      this.Store.UpsertGroup(Group);
      this.SocialView.UpdateBadges();
      this.SocialView.RenderFriendsView();
      this.SocialView.RenderDmThreads();
      if (this.SocialView.ActiveThreadType === 'group' && this.SocialView.ActiveGroupId === Group.GroupId) {
        this.SocialView.RenderGroupConversation(Group.GroupId, { ForceBottom: false });
      }
    }

    OnGroupDeleted(GroupId) {
      if (!GroupId) return;
      this.Store.DeleteGroup(GroupId);
      if (this.SocialView.ActiveThreadType === 'group' && this.SocialView.ActiveGroupId === GroupId) {
        this.SocialView.ResetDmPane();
      }
      this.SocialView.UpdateBadges();
      this.SocialView.RenderFriendsView();
      this.SocialView.RenderDmThreads();
    }

    async OnGroupMessage(Payload) {
      const Msg = Payload && Payload.Message;
      const Group = Payload && Payload.Group;
      if (Group) this.Store.UpsertGroup(Group);
      if (!Msg || !Msg.GroupId || Msg.FromUserId === this.Store.UserId) return;

      let ImageId = null;
      if (Msg.Image && this.Media.IsSafeImageDataUrl(Msg.Image)) {
        ImageId = `img_${Msg.MsgId || Date.now()}`;
        await this.Media.SaveImage(ImageId, Msg.Image);
      }

      let AudioId = null;
      if (Msg.Audio && this.Media.IsSafeAudioDataUrl(Msg.Audio)) {
        AudioId = `aud_${Msg.MsgId || Date.now()}`;
        await this.Media.SaveAudio(AudioId, Msg.Audio);
      }

      const Added = this.Store.AppendGroupMessage(Msg.GroupId, {
        MsgId: Msg.MsgId || null,
        FromMe: false,
        FromUserId: Msg.FromUserId,
        FromUsername: Msg.FromUsername,
        FromTag: Msg.FromTag,
        Text: Msg.Text || '',
        ImageId,
        AudioId,
        AudioDuration: Msg.AudioDuration || 0,
        Timestamp: Msg.Timestamp || Date.now()
      });
      if (!Added) return;

      if (this.Store.GetUserStatus(Msg.FromUserId) === 'offline') {
        this.Store.UpdateFriendStatus({
          UserId: Msg.FromUserId,
          Username: Msg.FromUsername,
          Tag: Msg.FromTag,
          Status: 'online'
        });
      }

      const ViewingGroup = this.SocialView.ActiveThreadType === 'group'
        && this.SocialView.ActiveGroupId === Msg.GroupId
        && !this.El('ViewMessages').classList.contains('hidden');

      if (ViewingGroup) {
        this.SocialView.UpdateGroupHeaderStatus(Msg.GroupId);
        const GroupList = this.Store.GroupMessages[Msg.GroupId] || [];
        this.SocialView.AppendLiveMessage('group', Msg.GroupId, GroupList[GroupList.length - 1]);
      } else {
        this.Store.IncrementUnreadGroup(Msg.GroupId);
        this.SocialView.UpdateBadges();
        const TargetGroup = this.Store.GetGroup(Msg.GroupId);
        const GroupTitle = TargetGroup ? TargetGroup.Name : this.I18n.Translate('NotifyGroupMessageTitle');
        const AttachmentLabel = Msg.Audio ? this.I18n.Translate('VoiceMessageLabel') : this.I18n.Translate('PhotoLabel');
        const PreviewText = Msg.Text
          ? `${Msg.FromUsername}: ${Msg.Text}`
          : `${Msg.FromUsername}: ${AttachmentLabel}`;
        this.Notify.Notify({
          Title: GroupTitle,
          Body: PreviewText,
          AvatarHtml: Social.RenderGroupAvatarHtml(TargetGroup ? TargetGroup.Avatar : '', 'sm'),
          Url: '/messages',
          Tag: `abalone-group-${Msg.GroupId}`,
          OnClick: () => this.SocialView.OpenGroupChat(Msg.GroupId)
        });
      }
      this.SocialView.RenderFriendsView();
      this.SocialView.RenderDmThreads();
    }

    OnFriendStatus(Data) {
      this.Store.UpdateFriendStatus(Data);
      if (!this.El('ViewHome').classList.contains('hidden') || !this.El('ViewFriends').classList.contains('hidden')) {
        this.SocialView.ScheduleRefreshActiveUsers();
      }
      this.SocialView.RenderFriendsView();
      this.SocialView.RenderHomeDashboard();
      this.SocialView.RenderDmThreads();
      if (this.SocialView.ActiveDmPeerId === Data.UserId) {
        this.SocialView.UpdateDmHeaderStatus(Data.UserId);
      }
      if (this.SocialView.ActiveThreadType === 'group' && this.SocialView.ActiveGroupId) {
        this.SocialView.UpdateGroupHeaderStatus(this.SocialView.ActiveGroupId);
      }
    }

    async OnDirectMessage(Msg) {
      if (!Msg || !this.Store.IsFriend(Msg.FromUserId)) return;

      this.Store.UpdateFriendStatus({
        UserId: Msg.FromUserId,
        Username: Msg.FromUsername,
        Tag: Msg.FromTag,
        Avatar: Msg.FromAvatar,
        Elo: Msg.FromElo,
        Status: 'online'
      });

      let ImageId = null;
      if (Msg.Image && this.Media.IsSafeImageDataUrl(Msg.Image)) {
        ImageId = `img_${Msg.MsgId || Date.now()}`;
        await this.Media.SaveImage(ImageId, Msg.Image);
      }

      let AudioId = null;
      if (Msg.Audio && this.Media.IsSafeAudioDataUrl(Msg.Audio)) {
        AudioId = `aud_${Msg.MsgId || Date.now()}`;
        await this.Media.SaveAudio(AudioId, Msg.Audio);
      }

      const Added = this.Store.AppendDirectMessage(
        Msg.FromUserId,
        false,
        Msg.Text || '',
        Msg.Timestamp,
        'sent',
        Msg.MsgId || null,
        ImageId,
        AudioId,
        Msg.AudioDuration || 0
      );
      if (!Added) return;

      if (this.SocialView.ActiveDmPeerId === Msg.FromUserId && !this.El('ViewMessages').classList.contains('hidden')) {
        const DmList = this.Store.DirectMessages[Msg.FromUserId] || [];
        this.SocialView.AppendLiveMessage('dm', Msg.FromUserId, DmList[DmList.length - 1]);
      } else {
        this.Store.IncrementUnreadDm(Msg.FromUserId);
        this.SocialView.UpdateBadges();
        const AttachmentLabel = Msg.Audio ? this.I18n.Translate('VoiceMessageLabel') : this.I18n.Translate('PhotoLabel');
        const PreviewBody = Msg.Text
          ? `${Msg.FromUsername}: ${Msg.Text}`
          : `${Msg.FromUsername}: ${AttachmentLabel}`;
        this.Notify.Notify({
          Title: this.I18n.Translate('NotifyNewMessageTitle'),
          Body: PreviewBody,
          AvatarHtml: Social.RenderAvatarHtml(Msg.FromAvatar, Msg.FromUsername, 'sm'),
          Url: '/messages',
          Tag: `abalone-dm-${Msg.FromUserId}`,
          OnClick: () => this.SocialView.OpenDmWith(Msg.FromUserId)
        });
      }
      this.SocialView.RenderDmThreads();
    }

    OnChallengeIncoming(Data) {
      this.PendingChallenge = Data;
      this.El('ChallengeFromAvatar').innerHTML = Social.RenderAvatarHtml(Data.FromUser.Avatar, Data.FromUser.Username, 'lg');
      const TimeLabel = Data.TimeControl > 0
        ? this.I18n.Translate('MinShort', { Min: Math.floor(Data.TimeControl / 60) })
        : this.I18n.Translate('Unlimited');
      const DescText = this.I18n.Translate('ChallengeDesc', {
        Name: Data.FromUser.Username,
        Elo: Data.FromUser.Elo,
        Time: TimeLabel
      });
      this.El('ChallengeIncomingDesc').textContent = DescText;
      this.El('ChallengeIncomingModal').classList.remove('hidden');

      if (document.hidden) {
        this.Notify.Notify({
          Title: this.I18n.Translate('NotifyChallengeTitle'),
          Body: DescText,
          AvatarHtml: Social.RenderAvatarHtml(Data.FromUser.Avatar, Data.FromUser.Username, 'sm'),
          Url: '/',
          Tag: `abalone-chal-${Data.FromUser.UserId}`
        });
      }
    }

    HandleRouteChange(Route, Path) {
      if (Route.View === 'game' && this.Game.Mode && this.Game.GameState) {
        this.ShowGameScreen(false);
        return;
      }

      if (Route.View !== 'messages' && this.SocialView) {
        this.SocialView.CancelVoiceRecording();
        this.SocialView.StopActiveAudio();
      }

      this.El('GameView').classList.add('hidden');
      this.El('AppLayout').classList.remove('in-game', 'in-activity');
      this.El('BottomNav').classList.remove('hidden');

      ['ViewHome', 'ViewMobilePlayHub', 'ViewPlaySetup', 'ViewFriends', 'ViewMessages', 'ViewHistory', 'ViewSettings']
        .forEach((Id) => this.El(Id).classList.add('hidden'));

      const IsMobile = Root.innerWidth <= 900;

      if (Route.View === 'mobilePlayHub') {
        if (!IsMobile) {
          this.SelectPlayMode('online');
          this.El('ViewPlaySetup').classList.remove('hidden');
        } else {
          this.El('AppLayout').classList.add('in-activity');
          this.El('BottomNav').classList.add('hidden');
          this.El('ViewMobilePlayHub').classList.remove('hidden');
        }
      } else if (Route.View === 'playSetup') {
        this.SelectPlayMode(Route.PlayMode || 'online');
        this.El('ViewPlaySetup').classList.remove('hidden');
        if (IsMobile) {
          this.El('AppLayout').classList.add('in-activity');
          this.El('BottomNav').classList.add('hidden');
        }
      } else if (Route.View === 'friends') {
        this.El('ViewFriends').classList.remove('hidden');
        this.SocialView.RefreshFriendsStatuses();
        this.SocialView.RenderFriendsView();
      } else if (Route.View === 'messages') {
        this.El('ViewMessages').classList.remove('hidden');
        if (this.SocialView.DmScroll) this.SocialView.DmScroll.SyncAfterLayout();
        this.SocialView.UpdateChatNotifyPrompt();
        this.SocialView.RefreshFriendsStatuses();
        this.SocialView.RenderDmThreads();
        if (this.SocialView.ActiveThreadType === 'group' && this.SocialView.ActiveGroupId) {
          this.SocialView.RenderGroupConversation(this.SocialView.ActiveGroupId, { ForceBottom: false });
        } else if (this.SocialView.ActiveDmPeerId) {
          this.SocialView.RenderDmConversation(this.SocialView.ActiveDmPeerId, { ForceBottom: false });
        }
      } else if (Route.View === 'history') {
        this.El('ViewHistory').classList.remove('hidden');
        this.SocialView.RenderHistoryView();
      } else if (Route.View === 'settings') {
        this.El('ViewSettings').classList.remove('hidden');
      } else {
        if (IsMobile && this.Game.HasActiveUnfinishedGame()) {
          this.ShowGameScreen(true);
          return;
        }
        this.El('ViewHome').classList.remove('hidden');
        this.SocialView.RefreshActiveUsers();
        this.SocialView.RenderHomeDashboard();
      }

      document.querySelectorAll('.nav-item[data-route], .bnav-item[data-route]').forEach((Node) => {
        const RouteKey = Node.dataset.route;
        const Active = RouteKey === Path || (RouteKey.startsWith('/play') && Path.startsWith('/play'));
        Node.classList.toggle('active', Active);
      });

      this.El('BtnReturnToGame').classList.toggle('hidden', !this.Game.Mode || !this.Game.GameState);
      this.UpdateActiveGameCards();
    }

    NavigatePlayWithActiveGuard(TargetPath, ActionAfterLeave = null) {
      if (!this.Game.HasActiveUnfinishedGame()) {
        if (typeof ActionAfterLeave === 'function') ActionAfterLeave();
        else this.Router.Navigate(TargetPath);
        return;
      }

      const ModeSuffixMap = {
        '/play/online': 'Online',
        '/play/bots': 'Bots',
        '/play/room': 'Room',
        '/play/local': 'Local'
      };
      const Suffix = ModeSuffixMap[TargetPath] || 'Online';
      const Prefix = this.Game.Mode === 'local' ? 'SwitchEnd' : 'SwitchResign';

      this.ShowGameScreen(false);
      this.GameView.OpenResignConfirm({
        Title: this.I18n.Translate('SwitchModeTitle'),
        Desc: this.I18n.Translate('SwitchModeDesc'),
        ConfirmText: this.I18n.Translate(`${Prefix}${Suffix}`),
        OnConfirm: () => {
          if (this.Game.Mode === 'online') this.Online.Resign();
          this.Game.ExitGame();
          ['RoomBanner', 'DrawBanner', 'AbandonBanner', 'WinModal', 'ResignModal', 'DrawConfirmModal', 'MobileOptionsModal']
            .forEach((Id) => this.El(Id).classList.add('hidden'));
          this.El('GameSidePanel').classList.remove('open');
          this.El('BtnReturnToGame').classList.add('hidden');
          if (typeof ActionAfterLeave === 'function') ActionAfterLeave();
          else this.Router.Navigate(TargetPath);
        }
      });
    }

    SelectPlayMode(Mode) {
      this.Game.PlayMode = Mode;
      const TitleKeys = {
        online: 'NavOnlinePlay',
        bots: 'NavBotsPlay',
        room: 'NavPrivateRoom',
        local: 'NavLocalPlay'
      };
      this.El('MobileSetupTitle').textContent = this.I18n.Translate(TitleKeys[Mode] || 'NavPlay');

      document.querySelectorAll('#SetupModeTabs .smtab').forEach((Btn) => {
        Btn.classList.toggle('active', Btn.dataset.playMode === Mode);
      });
      this.El('PaneOnline').classList.toggle('hidden', Mode !== 'online');
      this.El('PaneBots').classList.toggle('hidden', Mode !== 'bots');
      this.El('PaneRoom').classList.toggle('hidden', Mode !== 'room');
      this.El('PaneLocal').classList.toggle('hidden', Mode !== 'local');

      if (this.El('TimeControlGroup')) {
        this.El('TimeControlGroup').classList.toggle('hidden', Mode === 'bots');
      }

      this.UpdatePreviewHeaderNames();
    }

    UpdatePreviewHeaderNames() {
      const IsBots = this.Game.PlayMode === 'bots';
      if (IsBots) {
        const BotProfile = Social.BotProfiles[this.Game.BotDifficulty] || Social.BotProfiles.medium;
        const BotName = Social.GetBotName(this.Game.BotDifficulty, this.I18n);
        this.El('PreviewTopName').textContent = `${BotName} (${BotProfile.Elo})`;
        this.El('SelectedBotLabel').textContent = this.I18n.Translate('SelectedBot', {
          Name: BotName,
          Elo: BotProfile.Elo
        });
      } else {
        this.El('PreviewTopName').textContent = this.I18n.Translate('Opponent');
      }

      if (this.El('PreviewTopClock')) this.El('PreviewTopClock').classList.toggle('hidden', IsBots);
      if (this.El('PreviewBottomClock')) this.El('PreviewBottomClock').classList.toggle('hidden', IsBots);

      const TimeText = this.Game.TimeControl > 0
        ? this.GameView.FormatClock(this.Game.TimeControl)
        : this.I18n.Translate('Unlimited');
      this.El('PreviewTopClock').textContent = TimeText;
      this.El('PreviewBottomClock').textContent = TimeText;
    }

    UpdateActiveGameCards() {
      const HasLiveGame = Boolean(
        this.Game.Mode
        && this.Game.Mode !== 'replay'
        && this.Game.GameState
        && !this.Game.GameState.Winner
      );
      const HomeCard = this.El('HomeActiveGameCard');
      const MobileBar = this.El('MobileReturnBar');
      const GameHidden = this.El('GameView').classList.contains('hidden');

      if (MobileBar) {
        MobileBar.classList.toggle('hidden', !this.Game.HasActiveUnfinishedGame() || !GameHidden);
      }

      if (!HomeCard) return;
      HomeCard.classList.toggle('hidden', !HasLiveGame);
      if (!HasLiveGame) return;

      const State = this.Game.GameState;
      const IsSpectator = Boolean(this.Game.IsSpectator);
      const BadgeTextEl = this.El('HomeActiveGameBadgeText');
      if (BadgeTextEl) {
        BadgeTextEl.textContent = this.I18n.Translate(IsSpectator ? 'SpectatingShortBadge' : 'ActiveMatchBadge');
      }

      let TitleText = this.I18n.Translate('NavPlay');
      let SubText = '';
      if (this.Game.Mode === 'online' && this.Game.OnlineRoom) {
        const Room = this.Game.OnlineRoom;
        const Black = Room.Players[Engine.Black];
        const White = Room.Players[Engine.White];
        if (IsSpectator) {
          const BName = Black ? Black.Username : this.I18n.Translate('BlackPlayer');
          const WName = White ? White.Username : this.I18n.Translate('WhitePlayer');
          TitleText = `${BName} vs ${WName}`;
          SubText = this.I18n.Translate('MovesCount', { Count: State.MoveCount || 0 });
        } else {
          const OppColor = this.Game.MyColor === Engine.Black ? Engine.White : Engine.Black;
          const Opp = Room.Players[OppColor];
          TitleText = Opp
            ? this.I18n.Translate('ActiveGameVs', { Name: Opp.Username })
            : this.I18n.Translate('WaitingOpponent');
          SubText = !Opp
            ? this.I18n.Translate('Waiting')
            : this.I18n.Translate(State.Turn === this.Game.MyColor ? 'YourTurn' : 'TheirTurn');
        }
      } else if (this.Game.Mode === 'bot') {
        const BotName = Social.GetBotName(this.Game.BotDifficulty, this.I18n);
        TitleText = this.I18n.Translate('ActiveGameVs', { Name: BotName });
        SubText = this.I18n.Translate(State.Turn === this.Game.MyColor ? 'YourTurn' : 'BotThinking');
      } else {
        TitleText = this.I18n.Translate('ModeLocal');
        SubText = this.I18n.Translate(State.Turn === Engine.Black ? 'BlackPlayer' : 'WhitePlayer');
      }

      this.El('HomeActiveGameTitle').textContent = TitleText;
      this.El('HomeActiveGameSub').textContent = SubText;
      this.Renderer.RenderMiniBoard(this.El('HomeMiniBoard'), State.Board, this.Game.IsBoardFlipped());
    }

    ShowGameScreen(PushUrl) {
      ['ViewHome', 'ViewMobilePlayHub', 'ViewPlaySetup', 'ViewFriends', 'ViewMessages', 'ViewHistory', 'ViewSettings']
        .forEach((Id) => this.El(Id).classList.add('hidden'));
      this.El('BottomNav').classList.add('hidden');
      this.El('BtnReturnToGame').classList.add('hidden');
      if (this.El('MobileReturnBar')) this.El('MobileReturnBar').classList.add('hidden');
      this.El('AppLayout').classList.add('in-game');
      this.El('GameView').classList.remove('hidden');

      if (PushUrl && this.Game.Mode === 'online' && this.Game.OnlineRoom && this.Game.OnlineRoom.Code) {
        history.pushState({}, '', `/game/${this.Game.OnlineRoom.Code}`);
      }
      this.GameView.RenderAll();
    }

    OnGameStarted(Mode, PushUrl) {
      if (Mode === 'replay') {
        this.GameView.ResetChat(`${this.Game.ReplayMeta.Opponent} (${this.Game.ReplayMeta.DateLabel})`);
        this.GameView.SetActiveSideTab('moves');
      } else {
        this.GameView.ResetChat(this.I18n.Translate('SysGameStarted'));
      }
      this.ShowGameScreen(PushUrl);
    }

    UpdateRoomNotifyPrompt() {
      const PromptBar = this.El('RoomNotifyPrompt');
      if (!PromptBar) return;
      if (this.Game.Mode !== 'online') {
        PromptBar.classList.add('hidden');
        return;
      }
      this.Notify.UpdatePromptBanner({
        BannerEl: PromptBar,
        TextEl: this.El('RoomNotifyPromptText'),
        ActionBtn: this.El('BtnEnableRoomNotify'),
        DismissBtn: this.El('BtnDismissRoomNotify')
      });
    }

    UpdateSettingsNotifyUi() {
      if (this.El('BtnToggleNotifications')) {
        this.El('BtnToggleNotifications').textContent = this.Notify.GetButtonLabel();
      }
      const HintEl = this.El('SettingsNotifyHint');
      if (!HintEl) return;
      const RawMode = this.Notify.GetRawPromptMode();
      if (RawMode === 'ios-browser') {
        HintEl.textContent = this.I18n.Translate('SettingsNotifyIosHint');
        HintEl.classList.remove('hidden');
      } else if (RawMode === 'denied') {
        HintEl.textContent = this.I18n.Translate('SettingsNotifyDeniedHint');
        HintEl.classList.remove('hidden');
      } else {
        HintEl.textContent = '';
        HintEl.classList.add('hidden');
      }
    }

    UpdateAllNotifyPrompts() {
      this.Notify.UpdatePromptBanner({
        BannerEl: this.El('HomeNotifyPrompt'),
        TextEl: this.El('HomeNotifyPromptText'),
        ActionBtn: this.El('BtnEnableHomeNotify'),
        DismissBtn: this.El('BtnDismissHomeNotify')
      });
      this.Notify.UpdatePromptBanner({
        BannerEl: this.El('DmNotifyPrompt'),
        TextEl: this.El('DmNotifyPromptText'),
        ActionBtn: this.El('BtnEnableChatNotify'),
        DismissBtn: this.El('BtnDismissChatNotify')
      });
      this.UpdateRoomNotifyPrompt();
      this.UpdateSettingsNotifyUi();
    }

    async HandleToggleNotifications(AllowDisable = false) {
      if (!AllowDisable && this.Notify.IsDesktopEnabled()) {
        this.UpdateAllNotifyPrompts();
        return;
      }
      const Res = await this.Notify.ToggleDesktopNotifications();
      this.UpdateAllNotifyPrompts();

      if (Res.Status === 'granted') {
        const Synced = await this.Notify.SyncPushSubscription(this.Online, this.Store.UserId);
        if (this.Online.Mode === 'socket' && !Synced) {
          this.ShowToast(this.I18n.Translate('ToastPushSyncRetry'));
        } else {
          this.ShowToast(this.I18n.Translate('ToastNotifyEnabled'));
        }
      } else if (Res.Status === 'off') {
        this.Notify.UnsubscribePush(this.Online);
      } else if (Res.Status === 'denied') {
        this.ShowToast(this.I18n.Translate('ToastNotifyDenied'));
      } else if (Res.Status === 'ios-browser' || Res.Status === 'unsupported') {
        this.ShowToast(this.I18n.Translate('ToastNotifyUnsupported'));
      }
    }

    SpectateMatch(Code, TargetUserId) {
      if (this.Game.HasActiveUnfinishedGame()) {
        this.NavigatePlayWithActiveGuard('/play/online', () => this.StartSpectating(Code, TargetUserId));
        return;
      }
      this.StartSpectating(Code, TargetUserId);
    }

    async StartSpectating(Code, TargetUserId) {
      this.ShowToast(this.I18n.Translate('ToastJoiningRoom'));
      const Res = await this.Online.SpectateRoom(Code, TargetUserId);
      if (Res && Res.Ok && Res.Room) {
        this.Game.HandleOnlineRoomUpdate(Res.Room);
      } else if (Res && Res.ErrorCode === 'AlreadyPlayingWithFriend') {
        this.ShowToast(this.I18n.Translate('ErrAlreadyPlayingWithFriend'));
        this.ShowGameScreen(true);
      } else {
        this.ShowToast(this.I18n.TranslateError((Res && Res.ErrorCode) || 'RoomNotFound'));
      }
    }

    OnOnlineRoomSynced(Room, IsNewRoom, JustFinished = false) {
      const HasSpectatorMsgs = Boolean(
        JustFinished
        && !this.Game.IsSpectator
        && Array.isArray(Room.ChatHistory)
        && Room.ChatHistory.some((Msg) => Msg.IsSpectator)
      );
      if (IsNewRoom || HasSpectatorMsgs) {
        this.GameView.ResetChat('');
        if (Array.isArray(Room.ChatHistory)) {
          Room.ChatHistory.forEach((Msg) => this.GameView.AppendChatMessage(Msg, true));
        }
        if (HasSpectatorMsgs) {
          this.GameView.AppendChatMessage({ System: true, Text: this.I18n.Translate('SpectatorChatUnlocked') }, false);
        }
      }
      if (!Room.State.Winner) {
        this.El('WinModal').classList.add('hidden');
        this.El('RematchIncomingModal').classList.add('hidden');
        this.El('ChallengeIncomingModal').classList.add('hidden');
        this.PendingRematch = null;
      }
      this.El('MatchModal').classList.add('hidden');
      this.El('BannerRoomCode').textContent = Room.Code;
      this.UpdateRoomNotifyPrompt();
      this.ShowGameScreen(true);
      this.UpdateActiveGameCards();

      if (!this.Game.IsSpectator && Room.State.Winner && Room.RematchOffer === this.Game.MyColor) {
        this.El('BtnRematch').textContent = this.I18n.Translate('WaitingReply');
        this.El('BtnRematch').disabled = true;
      }
    }

    OnGameFinished(WinnerColor) {
      this.SocialView.UpdateProfileUi();
      this.SocialView.RenderHomeDashboard();
      this.El('RematchIncomingModal').classList.add('hidden');
      this.UpdateActiveGameCards();
      this.GameView.ShowWinModal(WinnerColor);
    }

    ExitGameToHome(TargetRoute = '/') {
      this.Game.ExitGame();
      ['RoomBanner', 'SpectatorBanner', 'DrawBanner', 'AbandonBanner', 'WinModal', 'ResignModal', 'DrawConfirmModal', 'MobileOptionsModal', 'RematchIncomingModal']
        .forEach((Id) => this.El(Id).classList.add('hidden'));
      this.El('GameSidePanel').classList.remove('open');
      this.El('BtnReturnToGame').classList.add('hidden');
      this.UpdateActiveGameCards();
      this.Router.Navigate(TargetRoute);
    }

    InitBotCards() {
      document.querySelectorAll('[data-bot-av]').forEach((Slot) => {
        Slot.innerHTML = Social.RenderBotAvatarHtml(Slot.dataset.botAv);
      });
      document.querySelectorAll('.bot-profile-card').forEach((Card) => {
        Card.addEventListener('click', () => {
          document.querySelectorAll('.bot-profile-card').forEach((C) => C.classList.remove('active'));
          Card.classList.add('active');
          this.Game.BotDifficulty = Card.dataset.bot;
          this.UpdatePreviewHeaderNames();
        });
      });
    }

    BindGlobalEvents() {
      this.El('BtnReturnToGame').addEventListener('click', () => this.ShowGameScreen(true));
      if (this.El('HomeActiveGameCard')) {
        this.El('HomeActiveGameCard').addEventListener('click', () => this.ShowGameScreen(true));
      }
      if (this.El('BtnHomeReturnGame')) {
        this.El('BtnHomeReturnGame').addEventListener('click', (Ev) => {
          Ev.stopPropagation();
          this.ShowGameScreen(true);
        });
      }
      if (this.El('MobileReturnBar')) {
        this.El('MobileReturnBar').addEventListener('click', () => this.ShowGameScreen(true));
      }

      this.El('NavPlayBtn').addEventListener('click', (Ev) => {
        if (this.Game.HasActiveUnfinishedGame()) {
          Ev.preventDefault();
          Ev.stopPropagation();
          this.ShowGameScreen(true);
        }
      });

      document.querySelectorAll('.flyout-item[data-route^="/play/"]').forEach((Item) => {
        Item.addEventListener('click', (Ev) => {
          if (this.Game.HasActiveUnfinishedGame()) {
            Ev.preventDefault();
            Ev.stopPropagation();
            this.NavigatePlayWithActiveGuard(Item.dataset.route);
          }
        });
      });

      document.querySelectorAll('#HomePlayTimeChips .ht-chip').forEach((Chip) => {
        Chip.addEventListener('click', (Ev) => {
          Ev.stopPropagation();
          document.querySelectorAll('#HomePlayTimeChips .ht-chip').forEach((C) => C.classList.remove('active'));
          Chip.classList.add('active');
          this.Game.TimeControl = Number(Chip.dataset.homeTime) || 0;
          document.querySelectorAll('#TimeSegmented .seg-btn').forEach((Seg) => {
            Seg.classList.toggle('active', Number(Seg.dataset.time) === this.Game.TimeControl);
          });
          this.UpdatePreviewHeaderNames();
        });
      });

      this.El('BtnHomeQuickPlay').addEventListener('click', () => {
        if (this.Game.HasActiveUnfinishedGame()) {
          this.NavigatePlayWithActiveGuard('/play/online');
          return;
        }
        this.El('BtnQuickMatch').click();
      });

      this.El('BtnShortcutBots').addEventListener('click', () => this.NavigatePlayWithActiveGuard('/play/bots'));
      this.El('BtnShortcutRoom').addEventListener('click', () => this.NavigatePlayWithActiveGuard('/play/room'));
      this.El('BtnShortcutLocal').addEventListener('click', () => this.NavigatePlayWithActiveGuard('/play/local'));
      this.El('BtnDashGoFriends').addEventListener('click', () => this.Router.Navigate('/friends'));
      this.El('BtnDashGoHistory').addEventListener('click', () => this.Router.Navigate('/history'));
      this.El('BtnHomeFriendsQuick').addEventListener('click', () => this.Router.Navigate('/friends'));
      this.El('BtnMobileOpenPlayHub').addEventListener('click', () => {
        if (this.Game.HasActiveUnfinishedGame()) {
          this.ShowGameScreen(true);
          return;
        }
        this.Router.Navigate('/play');
      });
      this.El('BtnHubBack').addEventListener('click', () => this.Router.Navigate('/'));
      this.El('BtnSetupBack').addEventListener('click', () => this.Router.Navigate('/play'));

      document.querySelectorAll('[data-play-mode]').forEach((Node) => {
        Node.addEventListener('click', () => this.Router.Navigate(`/play/${Node.dataset.playMode}`));
      });

      this.El('LayoutSegmented').addEventListener('click', (Ev) => {
        const Btn = Ev.target.closest('.seg-btn');
        if (!Btn) return;
        document.querySelectorAll('#LayoutSegmented .seg-btn').forEach((B) => B.classList.remove('active'));
        Btn.classList.add('active');
        this.Game.Layout = Btn.dataset.layout;
        this.Renderer.RenderPreview(this.Game.Layout);
      });

      this.El('TimeSegmented').addEventListener('click', (Ev) => {
        const Btn = Ev.target.closest('.seg-btn');
        if (!Btn) return;
        document.querySelectorAll('#TimeSegmented .seg-btn').forEach((B) => B.classList.remove('active'));
        Btn.classList.add('active');
        this.Game.TimeControl = Number(Btn.dataset.time) || 0;
        this.UpdatePreviewHeaderNames();
      });

      this.El('BtnPlayBot').addEventListener('click', () => this.Game.StartLocalOrBot('bot'));
      this.El('BtnPlayLocal').addEventListener('click', () => this.Game.StartLocalOrBot('local'));

      this.El('BtnQuickMatch').addEventListener('click', () => {
        this.RequireProfile(async () => {
          const TimeLabel = this.Game.TimeControl > 0
            ? this.I18n.Translate('MinShort', { Min: Math.floor(this.Game.TimeControl / 60) })
            : this.I18n.Translate('Unlimited');
          this.El('MatchWaitMeta').textContent = TimeLabel;
          this.El('MatchMoreMenu').classList.add('hidden');
          this.El('MatchModal').classList.remove('hidden');

          const Res = await this.Online.QuickMatch(this.Store.GetUserPayload(), this.Game.Layout, this.Game.TimeControl);
          if (!Res.Ok) {
            this.El('MatchModal').classList.add('hidden');
            this.ShowToast(this.I18n.TranslateError(Res.ErrorCode || 'UserOffline'));
          } else if (Res.Status === 'matched') {
            this.Game.HandleOnlineRoomUpdate(Res.Room);
          }
        });
      });

      this.El('BtnMatchMore').addEventListener('click', (Ev) => {
        Ev.stopPropagation();
        this.El('MatchMoreMenu').classList.toggle('hidden');
      });
      document.addEventListener('click', () => this.El('MatchMoreMenu').classList.add('hidden'));
      this.El('BtnCancelMatch').addEventListener('click', () => {
        this.Online.CancelMatch();
        this.El('MatchModal').classList.add('hidden');
      });

      const ConvertToPrivate = async (CopyInvite) => {
        this.Online.CancelMatch();
        this.El('MatchModal').classList.add('hidden');
        const Res = await this.Online.CreateRoom(this.Store.GetUserPayload(), this.Game.Layout, this.Game.TimeControl);
        if (Res.Ok) {
          this.Game.HandleOnlineRoomUpdate(Res.Room);
          if (CopyInvite) {
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(`${location.origin}/?room=${Res.Room.Code}`).catch(() => {});
            }
            this.ShowToast(this.I18n.Translate('ToastPrivateCreated'));
          }
        } else {
          this.ShowToast(this.I18n.TranslateError(Res.ErrorCode || 'RoomNotFound'));
        }
      };

      this.El('BtnMatchInvite').addEventListener('click', () => ConvertToPrivate(true));
      this.El('BtnMatchCreateRoom').addEventListener('click', () => ConvertToPrivate(false));

      this.El('BtnCreateRoom').addEventListener('click', () => {
        this.RequireProfile(async () => {
          this.ShowToast(this.I18n.Translate('ToastCreatingRoom'));
          const Res = await this.Online.CreateRoom(this.Store.GetUserPayload(), this.Game.Layout, this.Game.TimeControl);
          if (Res.Ok) this.Game.HandleOnlineRoomUpdate(Res.Room);
          else this.ShowToast(this.I18n.TranslateError(Res.ErrorCode || 'RoomNotFound'));
        });
      });

      this.El('BtnOpenJoinDialog').addEventListener('click', () => {
        this.El('InputJoinCodeModal').value = '';
        this.El('JoinCodeModal').classList.remove('hidden');
        this.El('InputJoinCodeModal').focus();
      });
      this.El('BtnCancelJoinCode').addEventListener('click', () => this.El('JoinCodeModal').classList.add('hidden'));
      this.El('BtnConfirmJoinCode').addEventListener('click', () => {
        const Code = this.El('InputJoinCodeModal').value.trim().toUpperCase();
        if (Code.length < 4) {
          this.ShowToast(this.I18n.Translate('ToastEnterValidCode'));
          return;
        }
        this.El('JoinCodeModal').classList.add('hidden');
        this.RequireProfile(async () => {
          this.ShowToast(this.I18n.Translate('ToastJoiningRoom'));
          const Res = await this.Online.JoinRoom(Code, this.Store.GetUserPayload());
          if (Res.Ok) this.Game.HandleOnlineRoomUpdate(Res.Room);
          else this.ShowToast(this.I18n.TranslateError(Res.ErrorCode || 'RoomNotFound'));
        });
      });

      this.El('BtnAcceptGlobalRematch').addEventListener('click', () => {
        this.El('RematchIncomingModal').classList.add('hidden');
        if (this.PendingRematch) {
          this.Online.RespondRematch(true, this.PendingRematch.RoomCode);
          this.PendingRematch = null;
        }
      });
      this.El('BtnDeclineGlobalRematch').addEventListener('click', () => {
        this.El('RematchIncomingModal').classList.add('hidden');
        if (this.PendingRematch) {
          this.Online.RespondRematch(false, this.PendingRematch.RoomCode);
          this.PendingRematch = null;
          this.ShowToast(this.I18n.Translate('ToastRematchDeclinedSelf'));
        }
      });

      this.El('BtnConfirmActionCancel').addEventListener('click', () => {
        this.PendingConfirmCallback = null;
        this.El('ConfirmActionModal').classList.add('hidden');
      });
      this.El('BtnConfirmActionOk').addEventListener('click', () => {
        this.El('ConfirmActionModal').classList.add('hidden');
        const Fn = this.PendingConfirmCallback;
        this.PendingConfirmCallback = null;
        if (typeof Fn === 'function') Fn();
      });

      this.El('BtnDeclineFriendInvite').addEventListener('click', () => {
        this.PendingFriendInvite = null;
        this.El('FriendInviteModal').classList.add('hidden');
      });
      this.El('BtnAcceptFriendInvite').addEventListener('click', () => {
        const TargetUser = this.PendingFriendInvite;
        this.PendingFriendInvite = null;
        this.El('FriendInviteModal').classList.add('hidden');
        if (!TargetUser) return;
        this.RequireProfile(async () => {
          const ExistingReq = this.Store.FriendRequests.find((R) => R.UserId === TargetUser.UserId);
          if (ExistingReq) {
            this.Store.AddFriend({ ...ExistingReq, Status: 'online' });
            this.Store.RemoveFriendRequest(TargetUser.UserId);
            this.Online.RespondFriendRequest(TargetUser.UserId, true);
            this.SocialView.UpdateBadges();
            this.SocialView.RenderFriendsView();
            this.SocialView.RenderHomeDashboard();
            this.SocialView.RenderDmThreads();
            this.ShowToast(this.I18n.Translate('ToastFriendAccepted', { Name: ExistingReq.Username }));
            return;
          }
          const Res = await this.Online.SendFriendRequest(TargetUser.UserId);
          if (Res && Res.Ok) {
            this.ShowToast(this.I18n.Translate('ToastFriendReqSent'));
          } else {
            this.ShowToast(this.I18n.TranslateError((Res && Res.ErrorCode) || 'UserOffline'));
          }
        });
      });

      this.El('BtnAcceptChallenge').addEventListener('click', () => {
        this.El('ChallengeIncomingModal').classList.add('hidden');
        if (this.PendingChallenge) {
          const Challenge = this.PendingChallenge;
          this.PendingChallenge = null;
          this.Online.RespondChallenge(Challenge.FromUser.UserId, true, Challenge.Layout, Challenge.TimeControl);
        }
      });
      this.El('BtnDeclineChallenge').addEventListener('click', () => {
        this.El('ChallengeIncomingModal').classList.add('hidden');
        if (this.PendingChallenge) {
          const Challenge = this.PendingChallenge;
          this.PendingChallenge = null;
          this.Online.RespondChallenge(Challenge.FromUser.UserId, false, Challenge.Layout, Challenge.TimeControl);
        }
      });

      const OpenRules = () => this.El('RulesModal').classList.remove('hidden');
      ['BtnSidebarRules', 'BtnHomeRules', 'BtnHubRules', 'BtnSettingsRules', 'BtnMobileRules']
        .forEach((Id) => this.El(Id).addEventListener('click', OpenRules));
      this.El('BtnCloseRules').addEventListener('click', () => this.El('RulesModal').classList.add('hidden'));

      ['BtnProfile', 'BtnHomeProfile', 'BtnEditProfileHistory', 'BtnSettingsProfile']
        .forEach((Id) => this.El(Id).addEventListener('click', () => this.SocialView.OpenProfileModal()));

      const ShowPing = () => {
        if (!this.IsConnected) {
          this.ShowToast(this.I18n.Translate('ToastPingOffline'));
          return;
        }
        if (this.Game.Mode === 'online' && this.Game.OnlineRoom && !(this.Game.GameState && this.Game.GameState.Winner)) {
          const OppColor = this.Game.MyColor === Engine.Black ? Engine.White : Engine.Black;
          const Opp = this.Game.OnlineRoom.Players[OppColor];
          if (Opp && !Opp.Connected) {
            this.ShowToast(this.I18n.Translate('ToastPingOppOffline', { Ms: this.LastPingMs || 0 }));
            return;
          }
        }
        if (this.LastPingMs !== null) this.ShowToast(this.I18n.Translate('ToastPingGood', { Ms: this.LastPingMs }));
        else this.ShowToast(this.I18n.Translate('ToastConnected'));
      };
      this.El('MobileSignalBadge').addEventListener('click', ShowPing);
      this.El('PcSignalBadge').addEventListener('click', ShowPing);

      this.El('BtnToggleTheme').addEventListener('click', () => {
        const Current = document.documentElement.getAttribute('data-theme');
        const Next = Current === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', Next);
        this.Storage.Set('AbaloneTheme', Next);
      });

      this.El('BtnToggleSound').addEventListener('click', () => {
        const Enabled = this.Sound.Toggle();
        this.El('BtnToggleSound').textContent = this.I18n.Translate(Enabled ? 'SoundOn' : 'SoundOff');
      });

      [
        { BannerEl: this.El('HomeNotifyPrompt'), TextEl: this.El('HomeNotifyPromptText'), ActionBtn: this.El('BtnEnableHomeNotify'), DismissBtn: this.El('BtnDismissHomeNotify') },
        { BannerEl: this.El('DmNotifyPrompt'), TextEl: this.El('DmNotifyPromptText'), ActionBtn: this.El('BtnEnableChatNotify'), DismissBtn: this.El('BtnDismissChatNotify') },
        { BannerEl: this.El('RoomNotifyPrompt'), TextEl: this.El('RoomNotifyPromptText'), ActionBtn: this.El('BtnEnableRoomNotify'), DismissBtn: this.El('BtnDismissRoomNotify') }
      ].forEach((Elements) => {
        this.Notify.BindPromptBanner(Elements, {
          OnAction: () => this.HandleToggleNotifications(false),
          OnDismiss: () => this.UpdateAllNotifyPrompts()
        });
      });

      this.El('BtnToggleNotifications').addEventListener('click', () => {
        this.HandleToggleNotifications(true);
      });

      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          this.UpdateAllNotifyPrompts();
          this.Notify.SyncPushSubscription(this.Online, this.Store.UserId);
        }
      });

      this.El('LanguageSelect').value = this.I18n.GetLocale();
      this.El('LanguageSelect').addEventListener('change', (Ev) => {
        this.I18n.SetLocale(Ev.target.value);
        this.Notify.SyncPushSubscription(this.Online, this.Store.UserId);
        this.El('BtnToggleSound').textContent = this.I18n.Translate(this.Sound.IsEnabled() ? 'SoundOn' : 'SoundOff');
        this.UpdateAllNotifyPrompts();
        this.SocialView.UpdateProfileUi();
        this.SocialView.RenderHomeDashboard();
        this.SocialView.RenderFriendsView();
        this.SocialView.RenderHistoryView();
        this.SocialView.RenderDmThreads();
        if (!this.El('ViewMessages').classList.contains('hidden')) {
          if (this.SocialView.ActiveThreadType === 'group' && this.SocialView.ActiveGroupId) {
            this.SocialView.RenderGroupConversation(this.SocialView.ActiveGroupId);
          } else if (this.SocialView.ActiveDmPeerId) {
            this.SocialView.RenderDmConversation(this.SocialView.ActiveDmPeerId);
          }
        }
        this.UpdatePreviewHeaderNames();
        this.UpdateActiveGameCards();
        if (this.Game.GameState) this.GameView.RenderAll();
      });

      this.El('BtnServerSettings').addEventListener('click', () => {
        this.El('InputServerUrl').value = this.Online.ServerUrl || '';
        this.El('ServerModal').classList.remove('hidden');
      });
      this.El('BtnCloseServer').addEventListener('click', () => this.El('ServerModal').classList.add('hidden'));
      this.El('BtnSaveServer').addEventListener('click', async () => {
        const Url = this.El('InputServerUrl').value.trim();
        this.El('ServerModal').classList.add('hidden');
        this.ShowToast(this.I18n.Translate('ToastCheckingServer'));
        await this.Online.SetServerUrl(Url);
      });

      const SetTransferTab = (TabName) => {
        document.querySelectorAll('#TransferModeTabs .seg-btn').forEach((Btn) => {
          Btn.classList.toggle('active', Btn.dataset.transferTab === TabName);
        });
        this.El('TransferPaneSend').classList.toggle('hidden', TabName !== 'send');
        this.El('TransferPaneReceive').classList.toggle('hidden', TabName !== 'receive');
      };

      if (this.El('BtnOpenTransferModal')) {
        this.El('BtnOpenTransferModal').addEventListener('click', () => {
          SetTransferTab(this.Store.Username ? 'send' : 'receive');
          this.El('TransferCodeBox').classList.add('hidden');
          this.El('BtnCopyTransferCode').classList.add('hidden');
          this.El('InputTransferCode').value = '';
          this.El('TransferModal').classList.remove('hidden');
        });
      }
      if (this.El('BtnCloseTransferModal')) {
        this.El('BtnCloseTransferModal').addEventListener('click', () => {
          this.El('TransferModal').classList.add('hidden');
        });
      }
      document.querySelectorAll('#TransferModeTabs .seg-btn').forEach((Btn) => {
        Btn.addEventListener('click', () => SetTransferTab(Btn.dataset.transferTab));
      });
      if (this.El('BtnGenerateTransferCode')) {
        this.El('BtnGenerateTransferCode').addEventListener('click', () => {
          this.RequireProfile(async () => {
            const Bundle = this.Store.ExportTransferBundle();
            const Res = await this.Online.CreateTransferCode(Bundle, this.Store.DeviceId);
            if (Res && Res.Ok && Res.Code) {
              this.El('TransferGeneratedCode').textContent = Res.Code;
              this.El('TransferCodeBox').classList.remove('hidden');
              this.El('BtnCopyTransferCode').classList.remove('hidden');
            } else {
              this.ShowToast(this.I18n.TranslateError((Res && Res.ErrorCode) || 'TransferFailed'));
            }
          });
        });
      }
      if (this.El('BtnCopyTransferCode')) {
        this.El('BtnCopyTransferCode').addEventListener('click', async () => {
          const Code = this.El('TransferGeneratedCode').textContent;
          if (!Code || Code === '------') return;
          try {
            await navigator.clipboard.writeText(Code);
            this.ShowToast(this.I18n.Translate('ToastTransferCodeCopied'));
          } catch (_) {
            this.ShowToast(Code);
          }
        });
      }
      if (this.El('BtnClaimTransferCode')) {
        this.El('BtnClaimTransferCode').addEventListener('click', async () => {
          const Code = this.El('InputTransferCode').value.trim().toUpperCase();
          if (Code.length !== 6) {
            this.ShowToast(this.I18n.Translate('ToastEnterTransferCode'));
            return;
          }
          const Res = await this.Online.ClaimTransferCode(Code, this.Store.DeviceId);
          if (!Res || !Res.Ok || !Res.Bundle) {
            this.ShowToast(this.I18n.TranslateError((Res && Res.ErrorCode) || 'TransferNotFound'));
            return;
          }
          const Imported = await this.Store.ImportTransferBundle(Res.Bundle);
          if (!Imported) {
            this.ShowToast(this.I18n.TranslateError('TransferInvalidData'));
            return;
          }
          const NextTheme = this.Storage.Get('AbaloneTheme', 'dark');
          document.documentElement.setAttribute('data-theme', NextTheme);
          this.I18n.SetLocale(this.Storage.Get('AbaloneLocale', this.I18n.GetLocale()));
          this.El('LanguageSelect').value = this.I18n.GetLocale();
          this.El('BtnToggleSound').textContent = this.I18n.Translate(this.Sound.IsEnabled() ? 'SoundOn' : 'SoundOff');
          this.UpdateAllNotifyPrompts();
          this.SocialView.ResetDmPane();
          this.SocialView.UpdateProfileUi();
          this.SocialView.UpdateBadges();
          this.SocialView.RenderHomeDashboard();
          this.SocialView.RenderFriendsView();
          this.SocialView.RenderHistoryView();
          this.SocialView.RenderDmThreads();
          this.Online.RegisterUser(this.Store.GetUserPayload(), () => {
            this.SocialView.RefreshFriendsStatuses();
            this.Notify.SyncPushSubscription(this.Online, this.Store.UserId);
          });
          this.El('TransferModal').classList.add('hidden');
          this.ShowToast(this.I18n.Translate('ToastTransferComplete'));
        });
      }

      const TriggerInstall = async () => {
        if (this.DeferredInstallPrompt) {
          this.DeferredInstallPrompt.prompt();
          await this.DeferredInstallPrompt.userChoice;
          this.DeferredInstallPrompt = null;
          this.El('BtnInstallPwaHome').classList.add('hidden');
        } else {
          this.ShowToast(this.I18n.Translate('ToastPwaHint'));
        }
      };
      this.El('BtnInstallPwaHome').addEventListener('click', TriggerInstall);
      this.El('BtnInstallPwaSettings').addEventListener('click', TriggerInstall);

      Root.addEventListener('beforeinstallprompt', (Ev) => {
        Ev.preventDefault();
        this.DeferredInstallPrompt = Ev;
        this.El('BtnInstallPwaHome').classList.remove('hidden');
      });

      const Lightbox = this.El('ImageLightbox');
      const CloseLightbox = () => {
        if (Lightbox) Lightbox.classList.add('hidden');
        if (this.El('LightboxImg')) this.El('LightboxImg').src = '';
      };
      if (this.El('BtnCloseLightbox')) this.El('BtnCloseLightbox').addEventListener('click', CloseLightbox);
      if (Lightbox) {
        Lightbox.addEventListener('click', (Ev) => {
          if (Ev.target === Lightbox) CloseLightbox();
        });
      }
      document.addEventListener('keydown', (Ev) => {
        if (Ev.key === 'Escape' && Lightbox && !Lightbox.classList.contains('hidden')) {
          CloseLightbox();
        }
      });
    }

    async HandleAccountTransferredOut() {
      await this.Notify.UnsubscribePush(this.Online);
      await this.Store.ResetAccountAfterTransfer();
      this.El('TransferModal').classList.add('hidden');
      this.SocialView.ResetDmPane();
      this.SocialView.UpdateProfileUi();
      this.SocialView.UpdateBadges();
      this.SocialView.RenderHomeDashboard();
      this.SocialView.RenderFriendsView();
      this.SocialView.RenderHistoryView();
      this.SocialView.RenderDmThreads();
      this.ShowToast(this.I18n.Translate('ToastAccountMovedOut'));
    }

    async HandleFriendInviteParam(InviteId, FallbackName, FallbackTag) {
      if (!InviteId || InviteId === this.Store.UserId) {
        if (InviteId === this.Store.UserId) this.ShowToast(this.I18n.Translate('CannotAddSelfToast'));
        return;
      }
      const Existing = this.Store.Friends.find((F) => F.UserId === InviteId);
      if (Existing) {
        this.ShowToast(this.I18n.Translate('AlreadyFriendsToast', { Name: Existing.Username }));
        return;
      }

      let TargetUser = {
        UserId: InviteId,
        Username: FallbackName || 'Player',
        Tag: FallbackTag || Social.ComputeUserTag(InviteId),
        Avatar: 'preset:0',
        Elo: 1000,
        Status: 'online'
      };

      if (this.Online.Mode === 'socket' && this.Online.Socket && !this.Online.Socket.connected) {
        await new Promise((Resolve) => {
          this.Online.Socket.once('connect', Resolve);
          setTimeout(Resolve, 1200);
        });
      }

      if (this.Online.Mode === 'socket') {
        const Res = await this.Online.GetUserPreview(InviteId);
        if (Res && Res.Ok && Res.User) {
          TargetUser = Res.User;
        }
      }

      this.PendingFriendInvite = TargetUser;
      this.El('FriendInviteAvatar').innerHTML = Social.RenderAvatarHtml(TargetUser.Avatar, TargetUser.Username, 'lg');
      this.El('FriendInviteDesc').textContent = this.I18n.Translate('FriendInviteDesc', {
        Name: `${TargetUser.Username} #${TargetUser.Tag || Social.ComputeUserTag(TargetUser.UserId)} (${TargetUser.Elo || 1000})`
      });
      this.El('FriendInviteModal').classList.remove('hidden');
    }

    async Start() {
      const SavedTheme = this.Storage.Get('AbaloneTheme', 'dark');
      document.documentElement.setAttribute('data-theme', SavedTheme);

      this.I18n.ApplyToDom();
      this.El('BtnToggleSound').textContent = this.I18n.Translate(this.Sound.IsEnabled() ? 'SoundOn' : 'SoundOff');
      this.UpdateAllNotifyPrompts();

      await this.Store.HydrateFromIndexedDb();

      this.InitBotCards();
      this.SocialView.UpdateProfileUi();
      this.SocialView.UpdateBadges();
      this.Renderer.RenderPreview(this.Game.Layout);
      this.UpdatePreviewHeaderNames();
      this.SocialView.RenderHomeDashboard();

      this.BindGlobalEvents();
      this.Router.Init();

      Root.addEventListener('storage', (Ev) => {
        if (!Ev.key || !Ev.key.startsWith('Abalone')) return;
        this.Store.ReloadFromStorage();
        this.SocialView.UpdateProfileUi();
        this.SocialView.UpdateBadges();
        this.SocialView.RenderFriendsView();
        this.SocialView.RenderHomeDashboard();
        this.SocialView.RenderDmThreads();
        if (this.SocialView.ActiveThreadType === 'group') {
          if (this.SocialView.ActiveGroupId && !this.Store.GetGroup(this.SocialView.ActiveGroupId)) {
            this.SocialView.ResetDmPane();
          } else if (this.SocialView.ActiveGroupId && !this.El('ViewMessages').classList.contains('hidden')) {
            this.SocialView.RenderGroupConversation(this.SocialView.ActiveGroupId);
          }
        } else if (this.SocialView.ActiveDmPeerId && !this.Store.IsFriend(this.SocialView.ActiveDmPeerId)) {
          this.SocialView.ResetDmPane();
        } else if (this.SocialView.ActiveDmPeerId && !this.El('ViewMessages').classList.contains('hidden')) {
          this.SocialView.RenderDmConversation(this.SocialView.ActiveDmPeerId);
        }
      });

      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        try {
          if (typeof navigator.serviceWorker.register === 'function') {
            navigator.serviceWorker.register('/sw.js').catch(() => {});
          }
          if (typeof navigator.serviceWorker.addEventListener === 'function') {
            navigator.serviceWorker.addEventListener('message', (Ev) => {
              const Data = Ev.data;
              if (!Data || Data.Type !== 'NotificationOpen' || !Data.Url) return;
              if (Data.Url.startsWith('/game/') && this.Game.OnlineRoom) {
                this.ShowGameScreen(true);
              } else if (Data.Url === '/friends' || Data.Url === '/messages') {
                this.Router.Navigate(Data.Url);
              }
            });
          }
        } catch (_) {}
      }

      setInterval(() => {
        if (this.Online.Mode === 'socket') this.Online.MeasurePing();
      }, 3000);

      const Params = new URLSearchParams(location.search);
      const InviteRoomCode = Params.get('room');
      const FriendInviteId = Params.get('invite');
      const FriendInviteName = Params.get('name');
      const FriendInviteTag = Params.get('tag');
      if (InviteRoomCode || FriendInviteId) {
        history.replaceState({}, '', '/');
      }

      await this.Online.DetectBackend();

      if (InviteRoomCode && InviteRoomCode.length >= 4) {
        this.RequireProfile(async () => {
          const Res = await this.Online.JoinRoom(InviteRoomCode, this.Store.GetUserPayload());
          if (Res.Ok) this.Game.HandleOnlineRoomUpdate(Res.Room);
          else this.ShowToast(this.I18n.TranslateError(Res.ErrorCode || 'RoomNotFound'));
        });
        return;
      }

      if (FriendInviteId) {
        this.HandleFriendInviteParam(FriendInviteId, FriendInviteName, FriendInviteTag);
      }

      if (!this.Game.HasActiveUnfinishedGame() && !this.Game.OnlineRoom) {
        this.Router.Navigate(location.pathname, false);
      }
      this.UpdateActiveGameCards();
    }
  }

  const App = new AppBootstrap();
  App.Start();
})(typeof self !== 'undefined' ? self : this);
