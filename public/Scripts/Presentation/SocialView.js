(function (Root) {
  'use strict';

  const Social = Root.AbaloneSocial;
  const MessageHelper = Root.MessageHelper;

  class SocialView {
    constructor(Store, I18n, Online, Router, GameCtrl, Media, Notify, Actions) {
      this.Store = Store;
      this.I18n = I18n;
      this.Online = Online;
      this.Router = Router;
      this.Game = GameCtrl;
      this.Media = Media;
      this.Notify = Notify;
      this.Actions = Actions;
      this.ShowToast = Actions.ShowToast;
      this.RequireProfile = Actions.RequireProfile;
      this.OpenReplay = Actions.OpenReplay;
      this.OpenLightbox = Actions.OpenLightbox;
      this.ActiveDmPeerId = null;
      this.ActiveThreadType = null;
      this.ActiveGroupId = null;
      this.GroupModalState = null;
      this.TempGroupAvatar = '';
      this.TempAvatar = this.Store.Avatar;
      this.PendingProfileAction = null;
      this.PendingDmImage = null;
      this.PendingDmAudio = null;
      this.PendingDmAudioDuration = 0;
      this.VoiceRecorder = null;
      this.VoiceStream = null;
      this.VoiceChunks = [];
      this.VoiceTimer = null;
      this.VoiceStartedAt = 0;
      this.VoiceCancelled = false;
      this.ActiveAudioEl = null;
      this.ActiveAudioReset = null;
      this.PreviewAudioEl = null;
      this.ActiveUsers = [];
      this.ActiveUsersTimer = null;
      this.VisibleMessageLimit = 120;
      this.DmScroll = null;

      this.BindEvents();
    }

    ScheduleRefreshActiveUsers() {
      clearTimeout(this.ActiveUsersTimer);
      this.ActiveUsersTimer = setTimeout(() => {
        this.RefreshActiveUsers();
      }, 300);
    }

    RenderNameWithTag(Username, Tag, UserId) {
      const ResolvedTag = Tag || (UserId ? Social.ComputeUserTag(UserId) : '');
      const TagBadge = ResolvedTag ? ` <span class="user-tag">#${Social.EscapeHtml(ResolvedTag)}</span>` : '';
      return `${Social.EscapeHtml(Username)}${TagBadge}`;
    }

    El(Id) {
      return document.getElementById(Id);
    }

    UpdateBadges() {
      const ReqCount = this.Store.FriendRequests.length;
      const DmCount = this.Store.GetTotalUnreadDms();

      this.El('NavFriendsBadge').textContent = ReqCount;
      this.El('NavFriendsBadge').classList.toggle('hidden', ReqCount === 0);
      this.El('BnavFriendsBadge').classList.toggle('hidden', ReqCount === 0);

      this.El('NavMessagesBadge').textContent = DmCount;
      this.El('NavMessagesBadge').classList.toggle('hidden', DmCount === 0);
      this.El('BnavMessagesBadge').classList.toggle('hidden', DmCount === 0);
    }

    UpdateProfileUi() {
      const Name = this.Store.Username || this.I18n.Translate('SetUsername');
      this.El('HeaderUsername').textContent = Name;
      this.El('HeaderElo').textContent = this.Store.Elo;
      this.El('HomeUsername').textContent = Name;
      this.El('HomeElo').textContent = this.Store.Elo;

      if (this.El('PreviewMyName')) this.El('PreviewMyName').textContent = this.Store.Username || this.I18n.Translate('You');
      if (this.El('SettingsUsernameLabel')) {
        this.El('SettingsUsernameLabel').textContent = this.Store.Username
          ? `${this.Store.Username} #${this.Store.Tag} (${this.Store.Elo})`
          : this.I18n.Translate('NotSet');
      }
      if (this.El('ProfileTagPill')) {
        this.El('ProfileTagPill').textContent = `#${this.Store.Tag}`;
      }

      this.El('SidebarAvatarSlot').innerHTML = Social.RenderAvatarHtml(this.Store.Avatar, Name, 'sm');
      this.El('HomeAvatarSlot').innerHTML = Social.RenderAvatarHtml(this.Store.Avatar, Name, 'lg');
      if (this.El('PreviewMyAvatarSlot')) {
        this.El('PreviewMyAvatarSlot').innerHTML = Social.RenderAvatarHtml(this.Store.Avatar, Name, 'sm');
      }

      const Played = this.Store.Stats.Played || 0;
      const Won = this.Store.Stats.Won || 0;
      const Rate = Played > 0 ? Math.round((Won / Played) * 100) : 0;

      this.El('DStatPlayed').textContent = Played;
      this.El('DStatWon').textContent = Won;
      this.El('DStatRate').textContent = `%${Rate}`;
      this.El('DStatElo').textContent = this.Store.Elo;

      this.El('StatPlayed').textContent = Played;
      this.El('StatWon').textContent = Won;
      this.El('StatRate').textContent = `%${Rate}`;
    }

    FormatStatusText(Status) {
      if (Status === 'in_game') return this.I18n.Translate('StatusInGame');
      if (Status === 'online') return this.I18n.Translate('StatusOnline');
      return this.I18n.Translate('StatusOffline');
    }

    IsPlayingWithUser(UserId, RoomCode) {
      if (this.Game.Mode !== 'online' || this.Game.IsSpectator || !this.Game.OnlineRoom) return false;
      if (!this.Game.GameState || this.Game.GameState.Winner) return false;
      const ActiveRoom = this.Game.OnlineRoom;
      if (RoomCode && ActiveRoom.Code === RoomCode) return true;
      const Black = ActiveRoom.Players[1];
      const White = ActiveRoom.Players[2];
      return Boolean((Black && Black.UserId === UserId) || (White && White.UserId === UserId));
    }

    RenderMatchActionButton(User) {
      const SafeUid = Social.EscapeHtml(User.UserId);
      const SafeName = Social.EscapeHtml(User.Username || '');
      if (this.IsPlayingWithUser(User.UserId, User.RoomCode)) {
        return `<button class="btn-secondary sm in-match-pill" data-in-my-match="${SafeUid}" data-peer-name="${SafeName}">${this.I18n.Translate('InMatchWithYou')}</button>`;
      }
      if (User.Status === 'in_game' && User.RoomCode) {
        const SafeRoom = Social.EscapeHtml(User.RoomCode);
        return `<button class="btn-solid sm" data-watch-room="${SafeRoom}" data-watch-user="${SafeUid}">${this.I18n.Translate('WatchBtn')}</button>`;
      }
      return `<button class="btn-solid sm" data-challenge="${SafeUid}">${this.I18n.Translate('ChallengeBtn')}</button>`;
    }

    RenderHomeDashboard() {
      const FriendsBox = this.El('HomeFriendsList');
      if (this.Store.Friends.length === 0) {
        FriendsBox.innerHTML = `<div class="empty-state">${this.I18n.Translate('NoFriendsYet')}</div>`;
      } else {
        FriendsBox.innerHTML = '';
        const StatusOrder = (Status) => (Status === 'online' ? 0 : (Status === 'in_game' ? 1 : 2));
        const Sorted = [...this.Store.Friends].sort((A, B) => StatusOrder(A.Status) - StatusOrder(B.Status));
        Sorted.slice(0, 5).forEach((Friend) => {
          const Row = document.createElement('div');
          Row.className = 'friend-mini-row';
          const StatusLabel = this.IsPlayingWithUser(Friend.UserId, Friend.RoomCode)
            ? this.I18n.Translate('InMatchWithYou')
            : this.FormatStatusText(Friend.Status);
          Row.innerHTML = `
            <div class="person-cell">
              ${Social.RenderAvatarHtml(Friend.Avatar, Friend.Username, 'sm')}
              <div class="person-meta">
                <strong>${this.RenderNameWithTag(Friend.Username, Friend.Tag, Friend.UserId)}</strong>
                <span><span class="status-dot ${Friend.Status || 'offline'}" style="display:inline-block;margin-right:4px"></span>${StatusLabel} · ${Friend.Elo || 1000}</span>
              </div>
            </div>
            <div class="row-actions">
              <button class="btn-secondary sm" data-dm="${Social.EscapeHtml(Friend.UserId)}">${this.I18n.Translate('MessageBtn')}</button>
              ${this.RenderMatchActionButton(Friend)}
            </div>
          `;
          FriendsBox.appendChild(Row);
        });
      }

      this.RenderActivePlayers();
      this.RenderMatchRows(this.El('HomeRecentList'), this.Store.MatchHistory.slice(0, 5));
    }

    RenderHistoryView() {
      this.RenderMatchRows(this.El('MatchHistoryList'), this.Store.MatchHistory);
    }

    RenderMatchRows(Container, Items) {
      if (!Container) return;
      if (Items.length === 0) {
        Container.innerHTML = `<div class="empty-state">${this.I18n.Translate('NoMatchesYet')}</div>`;
        return;
      }
      Container.innerHTML = '';
      Items.forEach((Match) => {
        const Card = document.createElement('div');
        Card.className = 'match-row-card';
        const ResultKey = Match.Result === 'win' ? 'WinResult' : (Match.Result === 'draw' ? 'DrawResult' : 'LossResult');
        const EloDelta = Match.EloDelta ? ` (${Match.EloDelta > 0 ? '+' : ''}${Match.EloDelta})` : '';
        const TimeLabel = Match.TimeControl > 0
          ? this.I18n.Translate('MinShort', { Min: Math.floor(Match.TimeControl / 60) })
          : this.I18n.Translate('Unlimited');
        const ModeLabel = this.I18n.Translate(Match.ModeKey || 'ModeLocal');
        const MovesLabel = this.I18n.Translate('MovesCount', { Count: Match.MoveCount || 0 });
        const IsBotMatch = Match.BotDifficulty || (Match.OpponentAvatar && Match.OpponentAvatar.startsWith('bot:'));
        const BotDiff = Match.BotDifficulty || (IsBotMatch ? Match.OpponentAvatar.split(':')[1] : null);
        const DisplayOpponent = BotDiff
          ? `${Social.GetBotName(BotDiff, this.I18n)} (${(Social.BotProfiles[BotDiff] || Social.BotProfiles.medium).Elo})`
          : Match.Opponent;
        const AvatarHtml = BotDiff
          ? Social.RenderBotAvatarHtml(BotDiff, 'sm')
          : Social.RenderAvatarHtml(Match.OpponentAvatar, DisplayOpponent, 'sm');

        Card.innerHTML = `
          <div class="person-cell">
            ${AvatarHtml}
            <div class="person-meta">
              <strong>${Social.EscapeHtml(DisplayOpponent)}</strong>
              <span>${ModeLabel} · ${TimeLabel} · ${MovesLabel} · ${Social.EscapeHtml(Match.DateLabel)}</span>
            </div>
          </div>
          <span class="history-res ${Match.Result}">${this.I18n.Translate(ResultKey)}${EloDelta}</span>
        `;
        if (Array.isArray(Match.Snapshots) && Match.Snapshots.length > 0) {
          Card.addEventListener('click', () => this.OpenReplay(Match));
        }
        Container.appendChild(Card);
      });
    }

    async RefreshActiveUsers() {
      if (this.Online.Mode !== 'socket') return;
      const Res = await this.Online.GetActiveUsers();
      if (Res && Res.Ok && Array.isArray(Res.Users)) {
        this.ActiveUsers = Res.Users;
        this.RenderActivePlayers();
      }
    }

    RenderActivePlayers() {
      const FriendIds = new Set(this.Store.Friends.map((F) => F.UserId));
      const VisibleUsers = this.ActiveUsers.filter((U) => U.UserId && U.UserId !== this.Store.UserId);
      const HomeBox = this.El('HomeActivePlayersList');
      if (HomeBox) {
        if (VisibleUsers.length === 0) {
          HomeBox.innerHTML = `<div class="empty-state">${this.I18n.Translate('NoActivePlayers')}</div>`;
        } else {
          HomeBox.innerHTML = '';
          VisibleUsers.slice(0, 5).forEach((User) => {
            const IsFriend = FriendIds.has(User.UserId);
            const Row = document.createElement('div');
            Row.className = 'friend-mini-row';
            const SafeUid = Social.EscapeHtml(User.UserId);
            Row.innerHTML = `
              <div class="person-cell">
                ${Social.RenderAvatarHtml(User.Avatar, User.Username, 'sm')}
                <div class="person-meta">
                  <strong>${this.RenderNameWithTag(User.Username, User.Tag, User.UserId)}</strong>
                  <span><span class="status-dot ${User.Status || 'online'}" style="display:inline-block;margin-right:4px"></span>${this.FormatStatusText(User.Status)} · ${User.Elo || 1000}</span>
                </div>
              </div>
              <div class="row-actions">
                ${IsFriend ? '' : `<button class="btn-secondary sm" data-add-user="${SafeUid}">${this.I18n.Translate('AddBtn')}</button>`}
                ${this.RenderMatchActionButton(User)}
              </div>
            `;
            HomeBox.appendChild(Row);
          });
        }
      }

      const SuggestedBlock = this.El('SuggestedPlayersBlock');
      const SuggestedBox = this.El('SuggestedPlayersList');
      if (SuggestedBlock && SuggestedBox) {
        const Suggestions = VisibleUsers.filter((U) => !FriendIds.has(U.UserId));
        SuggestedBlock.classList.toggle('hidden', Suggestions.length === 0);
        SuggestedBox.innerHTML = '';
        Suggestions.slice(0, 8).forEach((User) => {
          const Row = document.createElement('div');
          Row.className = 'friend-mini-row';
          const SafeUid = Social.EscapeHtml(User.UserId);
          Row.innerHTML = `
            <div class="person-cell">
              ${Social.RenderAvatarHtml(User.Avatar, User.Username, 'sm')}
              <div class="person-meta">
                <strong>${this.RenderNameWithTag(User.Username, User.Tag, User.UserId)}</strong>
                <span><span class="status-dot ${User.Status || 'online'}" style="display:inline-block;margin-right:4px"></span>${this.FormatStatusText(User.Status)} · ${User.Elo || 1000}</span>
              </div>
            </div>
            <div class="row-actions">
              <button class="btn-secondary sm" data-add-user="${SafeUid}">${this.I18n.Translate('AddBtn')}</button>
              ${this.RenderMatchActionButton(User)}
            </div>
          `;
          SuggestedBox.appendChild(Row);
        });
      }
    }

    async RefreshFriendsStatuses() {
      this.RefreshActiveUsers();
      if (this.Online.Mode !== 'socket') return;
      const IdSet = new Set(this.Store.Friends.map((F) => F.UserId));
      this.Store.Groups.forEach((Group) => {
        if (!Array.isArray(Group.Members)) return;
        Group.Members.forEach((Member) => {
          if (Member && Member.UserId && Member.UserId !== this.Store.UserId) {
            IdSet.add(Member.UserId);
          }
        });
      });
      const Ids = Array.from(IdSet);
      if (Ids.length === 0) return;

      const Res = await this.Online.GetUsersStatus(Ids);
      if (Res && Res.Ok) {
        this.Store.Friends.forEach((Friend) => {
          if (Res.Statuses[Friend.UserId]) Object.assign(Friend, Res.Statuses[Friend.UserId]);
          else Friend.Status = 'offline';
        });
        this.Store.SaveFriends();

        let GroupChanged = false;
        this.Store.Groups.forEach((Group) => {
          if (!Array.isArray(Group.Members)) return;
          Group.Members.forEach((Member) => {
            if (!Member || Member.UserId === this.Store.UserId) return;
            const Next = Res.Statuses[Member.UserId];
            if (Next) {
              Object.assign(Member, Next);
            } else {
              Member.Status = 'offline';
              Member.RoomCode = null;
            }
            GroupChanged = true;
          });
        });
        if (GroupChanged) {
          this.Store.Storage.SetJson('AbaloneGroups', this.Store.Groups);
        }

        this.RenderFriendsView();
        this.RenderHomeDashboard();
        if (this.ActiveThreadType === 'group' && this.ActiveGroupId) {
          this.UpdateGroupHeaderStatus(this.ActiveGroupId);
        } else if (this.ActiveDmPeerId) {
          this.UpdateDmHeaderStatus(this.ActiveDmPeerId);
        }
      }
    }

    RenderFriendsView() {
      const ReqBlock = this.El('FriendRequestsBlock');
      const ReqList = this.El('FriendRequestsList');
      ReqBlock.classList.toggle('hidden', this.Store.FriendRequests.length === 0);
      ReqList.innerHTML = '';

      this.Store.FriendRequests.forEach((User) => {
        const Row = document.createElement('div');
        Row.className = 'friend-mini-row';
        const SafeUid = Social.EscapeHtml(User.UserId);
        Row.innerHTML = `
          <div class="person-cell">
            ${Social.RenderAvatarHtml(User.Avatar, User.Username, 'sm')}
            <div class="person-meta"><strong>${this.RenderNameWithTag(User.Username, User.Tag, User.UserId)}</strong><span>${User.Elo || 1000}</span></div>
          </div>
          <div class="row-actions">
            <button class="btn-solid sm" data-req-acc="${SafeUid}">${this.I18n.Translate('Accept')}</button>
            <button class="btn-secondary sm" data-req-dec="${SafeUid}">${this.I18n.Translate('Decline')}</button>
          </div>
        `;
        ReqList.appendChild(Row);
      });

      this.RenderActivePlayers();
      this.RenderGroupsSection();

      const ListBox = this.El('FriendsList');
      if (this.Store.Friends.length === 0) {
        ListBox.innerHTML = `<div class="empty-state">${this.I18n.Translate('NoFriendsLong')}</div>`;
        return;
      }
      ListBox.innerHTML = '';
      const MoreLabel = Social.EscapeHtml(this.I18n.Translate('MoreActionsTitle'));
      this.Store.Friends.forEach((Friend) => {
        const Row = document.createElement('div');
        Row.className = 'friend-mini-row';
        const SafeUid = Social.EscapeHtml(Friend.UserId);
        const StatusLabel = this.IsPlayingWithUser(Friend.UserId, Friend.RoomCode)
          ? this.I18n.Translate('InMatchWithYou')
          : this.FormatStatusText(Friend.Status);
        Row.innerHTML = `
          <div class="person-cell">
            ${Social.RenderAvatarHtml(Friend.Avatar, Friend.Username)}
            <div class="person-meta">
              <strong>${this.RenderNameWithTag(Friend.Username, Friend.Tag, Friend.UserId)}</strong>
              <span><span class="status-dot ${Friend.Status || 'offline'}" style="display:inline-block;margin-right:4px"></span>${StatusLabel} · ${Friend.Elo || 1000}</span>
            </div>
          </div>
          <div class="row-actions">
            <button class="btn-secondary sm" data-dm="${SafeUid}">${this.I18n.Translate('ChatBtn')}</button>
            ${this.RenderMatchActionButton(Friend)}
            <div class="row-menu-wrap">
              <button type="button" class="row-menu-btn" data-row-menu-btn aria-label="${MoreLabel}" title="${MoreLabel}">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
              </button>
              <div class="row-menu-popover hidden">
                <button type="button" class="row-menu-item" data-add-to-group="${SafeUid}">${this.I18n.Translate('AddToGroupBtn')}</button>
                <button type="button" class="row-menu-item danger" data-remove-friend="${SafeUid}">${this.I18n.Translate('RemoveBtn')}</button>
              </div>
            </div>
          </div>
        `;
        ListBox.appendChild(Row);
      });
    }

    RenderGroupsSection() {
      const Box = this.El('GroupsList');
      if (!Box) return;
      if (this.Store.Groups.length === 0) {
        Box.innerHTML = `<div class="empty-state">${this.I18n.Translate('NoGroupsYet')}</div>`;
        return;
      }
      Box.innerHTML = '';
      const MoreLabel = Social.EscapeHtml(this.I18n.Translate('MoreActionsTitle'));
      this.Store.Groups.forEach((Group) => {
        const Row = document.createElement('div');
        Row.className = 'friend-mini-row';
        const SafeGid = Social.EscapeHtml(Group.GroupId);
        const Members = Array.isArray(Group.Members) ? Group.Members : [];
        const NamesList = Members.map((M) => M.Username).join(', ');
        const CanAdd = Members.length < 3;
        Row.innerHTML = `
          <div class="person-cell">
            ${Social.RenderGroupAvatarHtml(Group.Avatar)}
            <div class="person-meta">
              <strong>${Social.EscapeHtml(Group.Name)}<span class="group-count-pill">${Members.length}/3</span></strong>
              <span>${Social.EscapeHtml(NamesList)}</span>
            </div>
          </div>
          <div class="row-actions">
            <button class="btn-secondary sm" data-group-chat="${SafeGid}">${this.I18n.Translate('ChatBtn')}</button>
            <div class="row-menu-wrap">
              <button type="button" class="row-menu-btn" data-row-menu-btn aria-label="${MoreLabel}" title="${MoreLabel}">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="12" cy="5" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="12" cy="19" r="1.8"/></svg>
              </button>
              <div class="row-menu-popover hidden">
                <button type="button" class="row-menu-item" data-group-edit="${SafeGid}">${this.I18n.Translate('EditGroupBtn')}</button>
                ${CanAdd ? `<button type="button" class="row-menu-item" data-group-add="${SafeGid}">${this.I18n.Translate('AddMemberBtn')}</button>` : ''}
                <button type="button" class="row-menu-item danger" data-group-leave="${SafeGid}">${this.I18n.Translate('LeaveGroupBtn')}</button>
              </div>
            </div>
          </div>
        `;
        Box.appendChild(Row);
      });
    }

    FormatDuration(Seconds) {
      const Total = Math.max(0, Math.round(Number(Seconds) || 0));
      const Mins = Math.floor(Total / 60);
      const Secs = Total % 60;
      return `${Mins}:${Secs < 10 ? '0' : ''}${Secs}`;
    }

    FormatLastMessagePreview(Messages, FallbackText) {
      const Last = Messages.length ? Messages[Messages.length - 1] : null;
      if (!Last) return FallbackText;
      if (Last.ImageId) {
        return Last.Text
          ? `${this.I18n.Translate('PhotoLabel')}: ${Last.Text}`
          : this.I18n.Translate('PhotoLabel');
      }
      if (Last.AudioId) {
        const AudioLabel = `${this.I18n.Translate('VoiceMessageLabel')} (${this.FormatDuration(Last.AudioDuration || 0)})`;
        return Last.Text ? `${AudioLabel}: ${Last.Text}` : AudioLabel;
      }
      return Last.Text || FallbackText;
    }

    RenderDmThreads() {
      const List = this.El('DmThreadsList');
      const Combined = [];

      this.Store.Groups.forEach((Group) => {
        const History = this.Store.GroupMessages[Group.GroupId] || [];
        const LastTs = History.length ? History[History.length - 1].Timestamp : (Group.UpdatedAt || Group.CreatedAt || 0);
        Combined.push({ Type: 'group', Group, History, LastTs });
      });

      this.Store.GetSortedThreads().forEach((Friend) => {
        const History = this.Store.DirectMessages[Friend.UserId] || [];
        const LastTs = History.length ? History[History.length - 1].Timestamp : 0;
        Combined.push({ Type: 'dm', Friend, History, LastTs });
      });

      Combined.sort((A, B) => B.LastTs - A.LastTs);

      if (Combined.length === 0) {
        List.innerHTML = `<div class="empty-state">${this.I18n.Translate('DmEmptyThreads')}</div>`;
        return;
      }
      List.innerHTML = '';

      Combined.forEach((Entry) => {
        const Btn = document.createElement('button');
        Btn.type = 'button';
        if (Entry.Type === 'group') {
          const Group = Entry.Group;
          const Unread = this.Store.UnreadGroupMsgs[Group.GroupId] || 0;
          const Count = Array.isArray(Group.Members) ? Group.Members.length : 2;
          const Fallback = this.I18n.Translate('MembersCount', { Count });
          const Preview = this.FormatLastMessagePreview(Entry.History, Fallback);
          const IsActive = this.ActiveThreadType === 'group' && this.ActiveGroupId === Group.GroupId;
          Btn.className = 'dm-thread-item' + (IsActive ? ' active' : '');
          Btn.innerHTML = `
            ${Social.RenderGroupAvatarHtml(Group.Avatar, 'sm')}
            <div class="person-meta" style="flex:1">
              <strong>${Social.EscapeHtml(Group.Name)}<span class="group-count-pill">${Count}/3</span></strong>
              <span>${Social.EscapeHtml(Preview)}</span>
            </div>
            ${Unread > 0 ? `<span class="nav-badge">${Unread}</span>` : ''}
          `;
          Btn.addEventListener('click', () => this.OpenGroupChat(Group.GroupId));
        } else {
          const Friend = Entry.Friend;
          const Unread = this.Store.UnreadDms[Friend.UserId] || 0;
          const Preview = this.FormatLastMessagePreview(Entry.History, this.FormatStatusText(Friend.Status));
          const IsActive = this.ActiveThreadType !== 'group' && this.ActiveDmPeerId === Friend.UserId;
          Btn.className = 'dm-thread-item' + (IsActive ? ' active' : '');
          Btn.innerHTML = `
            ${Social.RenderAvatarHtml(Friend.Avatar, Friend.Username, 'sm')}
            <div class="person-meta" style="flex:1">
              <strong>${Social.EscapeHtml(Friend.Username)}</strong>
              <span><span class="status-dot ${Friend.Status || 'offline'}" style="display:inline-block;margin-right:4px"></span>${Social.EscapeHtml(Preview)}</span>
            </div>
            ${Unread > 0 ? `<span class="nav-badge">${Unread}</span>` : ''}
          `;
          Btn.addEventListener('click', () => this.OpenDmWith(Friend.UserId));
        }
        List.appendChild(Btn);
      });
    }

    UpdateDmHeaderStatus(PeerId) {
      const Friend = this.Store.Friends.find((Item) => Item.UserId === PeerId);
      if (!Friend) return;
      this.El('DmPeerAvatar').innerHTML = Social.RenderAvatarHtml(Friend.Avatar, Friend.Username, 'sm');
      this.El('DmPeerName').textContent = Friend.Username;
      this.El('DmPeerStatus').textContent = this.FormatStatusText(Friend.Status);

      const OfflineBanner = this.El('DmOfflineBanner');
      if (OfflineBanner) {
        const IsOffline = !Friend.Status || Friend.Status === 'offline';
        OfflineBanner.classList.toggle('hidden', !IsOffline);
        if (IsOffline) {
          OfflineBanner.textContent = this.I18n.Translate('DmOfflineBanner', { Name: Friend.Username });
        }
      }
    }

    UpdateChatNotifyPrompt() {
      const PromptBar = this.El('DmNotifyPrompt');
      if (!PromptBar || !this.Notify) return;
      PromptBar.classList.toggle('hidden', !this.Notify.ShouldShowChatPrompt());
    }

    ResetDmPane() {
      this.ActiveDmPeerId = null;
      this.ActiveThreadType = null;
      this.ActiveGroupId = null;
      this.VisibleMessageLimit = 120;
      if (this.El('DmWorkspace')) this.El('DmWorkspace').classList.remove('chat-open');
      this.CancelVoiceRecording();
      this.ClearPendingDmAudio();
      this.StopActiveAudio();
      this.ClearPendingDmImage();
      if (this.El('BtnRecordDmVoice')) this.El('BtnRecordDmVoice').classList.add('hidden');
      if (this.El('BtnDmChallenge')) this.El('BtnDmChallenge').classList.add('hidden');
      if (this.El('BtnEditActiveGroup')) this.El('BtnEditActiveGroup').classList.add('hidden');
      if (this.El('DmForm')) this.El('DmForm').classList.add('hidden');
      if (this.El('DmOfflineBanner')) this.El('DmOfflineBanner').classList.add('hidden');
      if (this.El('DmPeerAvatar')) this.El('DmPeerAvatar').innerHTML = '';
      if (this.El('DmPeerName')) this.El('DmPeerName').textContent = this.I18n.Translate('SelectConversation');
      if (this.El('DmPeerStatus')) this.El('DmPeerStatus').textContent = '';
      if (this.El('DmMessagesBox')) {
        this.El('DmMessagesBox').innerHTML = `<div class="empty-state">${this.I18n.Translate('DmEmptyPlaceholder')}</div>`;
      }
      if (this.DmScroll) this.DmScroll.Reset();
    }

    OpenDmWith(PeerId) {
      this.CancelVoiceRecording();
      this.ClearPendingDmAudio();
      this.StopActiveAudio();
      this.ActiveThreadType = 'dm';
      this.ActiveGroupId = null;
      this.ActiveDmPeerId = PeerId;
      this.VisibleMessageLimit = 120;
      this.Store.ClearUnreadDm(PeerId);
      this.UpdateBadges();
      this.Router.Navigate('/messages');
      this.El('DmWorkspace').classList.add('chat-open');
      this.UpdateChatNotifyPrompt();
      this.RenderDmThreads();
      this.RenderDmConversation(PeerId, { ForceBottom: true });
    }

    OpenGroupChat(GroupId) {
      const Group = this.Store.GetGroup(GroupId);
      if (!Group) return;
      this.CancelVoiceRecording();
      this.ClearPendingDmAudio();
      this.StopActiveAudio();
      this.ActiveThreadType = 'group';
      this.ActiveGroupId = GroupId;
      this.ActiveDmPeerId = null;
      this.VisibleMessageLimit = 120;
      this.Store.ClearUnreadGroup(GroupId);
      this.UpdateBadges();
      this.Router.Navigate('/messages');
      this.El('DmWorkspace').classList.add('chat-open');
      this.UpdateChatNotifyPrompt();
      this.RenderDmThreads();
      this.RenderGroupConversation(GroupId, { ForceBottom: true });
      this.RefreshFriendsStatuses();
    }

    BuildMessageBubble(Msg, IsGroup) {
      const Bubble = document.createElement('div');
      Bubble.className = `dm-bubble ${Msg.FromMe ? 'me' : 'them'}`;

      if (IsGroup && !Msg.FromMe && Msg.FromUsername) {
        const SenderEl = document.createElement('div');
        SenderEl.className = 'dm-bubble-sender';
        SenderEl.textContent = Msg.FromTag ? `${Msg.FromUsername} #${Msg.FromTag}` : Msg.FromUsername;
        Bubble.appendChild(SenderEl);
      }

      if (Msg.ImageId && this.Media) {
        const ImgWrap = document.createElement('div');
        ImgWrap.className = 'dm-img-wrap';
        Bubble.appendChild(ImgWrap);
        this.Media.GetImage(Msg.ImageId).then((DataUrl) => {
          if (DataUrl) {
            const ImgEl = document.createElement('img');
            ImgEl.className = 'dm-img';
            ImgEl.src = DataUrl;
            ImgEl.alt = this.I18n.Translate('PhotoLabel');
            ImgEl.addEventListener('click', () => {
              if (typeof this.OpenLightbox === 'function') this.OpenLightbox(DataUrl);
            });
            ImgEl.onload = () => {
              if (this.DmScroll && this.DmScroll.IsFollowingBottom()) {
                this.DmScroll.ScrollToBottom(false);
              }
            };
            ImgWrap.appendChild(ImgEl);
          } else {
            const Fallback = document.createElement('span');
            Fallback.className = 'dm-img-expired';
            Fallback.textContent = this.I18n.Translate('ImageExpiredLocal');
            ImgWrap.appendChild(Fallback);
          }
        });
      }

      if (Msg.AudioId && this.Media) {
        const AudioWrap = document.createElement('div');
        AudioWrap.className = 'dm-audio-wrap';
        Bubble.appendChild(AudioWrap);
        this.Media.GetAudio(Msg.AudioId).then((DataUrl) => {
          if (DataUrl) {
            AudioWrap.appendChild(this.CreateVoicePlayerElement(DataUrl, Msg.AudioDuration || 0));
          } else {
            const Fallback = document.createElement('span');
            Fallback.className = 'dm-img-expired';
            Fallback.textContent = this.I18n.Translate('AudioExpiredLocal');
            AudioWrap.appendChild(Fallback);
          }
        });
      }

      if (Msg.Text) {
        Bubble.dataset.copyText = Msg.Text;
        Bubble.classList.add('msg-copyable');
        const TextSpan = document.createElement('div');
        TextSpan.className = 'dm-bubble-text';
        if (MessageHelper) {
          MessageHelper.RenderMessageText(TextSpan, Msg.Text);
        } else {
          TextSpan.textContent = Msg.Text;
        }
        Bubble.appendChild(TextSpan);
      }

      const Meta = document.createElement('div');
      Meta.className = 'dm-bubble-meta';
      const TimeStr = Msg.Timestamp
        ? new Date(Msg.Timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        : '';
      if (!IsGroup && Msg.FromMe) {
        const StatusLabel = Msg.Status === 'queued'
          ? this.I18n.Translate('DmStatusQueued')
          : this.I18n.Translate('DmStatusSent');
        Meta.textContent = `${TimeStr} · ${StatusLabel}`;
      } else {
        Meta.textContent = TimeStr;
      }
      Bubble.appendChild(Meta);

      return Bubble;
    }

    RenderMessagesList(Box, Messages, IsGroup, Options = {}) {
      const { PreserveScroll = false, ForceBottom = false } = typeof Options === 'boolean'
        ? { PreserveScroll: Options }
        : (Options || {});

      if (Messages.length === 0) {
        Box.innerHTML = `<div class="empty-state">${this.I18n.Translate('DmSayHello')}</div>`;
        if (this.DmScroll) this.DmScroll.Reset();
        return;
      }

      const WasAtBottom = this.DmScroll ? this.DmScroll.IsFollowingBottom() : true;
      const DistFromBottom = Math.max(0, Box.scrollHeight - Box.scrollTop);
      Box.innerHTML = '';

      let Slice = Messages;
      if (Messages.length > this.VisibleMessageLimit) {
        const HiddenCount = Messages.length - this.VisibleMessageLimit;
        Slice = Messages.slice(HiddenCount);
        const LoadBtn = document.createElement('button');
        LoadBtn.type = 'button';
        LoadBtn.className = 'btn-load-older';
        LoadBtn.textContent = this.I18n.Translate('LoadOlderMessages', { Count: HiddenCount });
        LoadBtn.addEventListener('click', () => {
          const PrevHeight = Box.scrollHeight;
          this.VisibleMessageLimit += 120;
          this.RenderMessagesList(Box, Messages, IsGroup, { PreserveScroll: true });
          Box.scrollTop = Box.scrollHeight - PrevHeight;
          if (this.DmScroll) this.DmScroll.SyncAfterLayout();
        });
        Box.appendChild(LoadBtn);
      }

      Slice.forEach((Msg) => {
        Box.appendChild(this.BuildMessageBubble(Msg, IsGroup));
      });

      if (PreserveScroll) return;

      if (ForceBottom || WasAtBottom) {
        if (this.DmScroll) this.DmScroll.ScrollToBottom(false);
        else Box.scrollTop = Box.scrollHeight;
      } else {
        Box.scrollTop = Math.max(0, Box.scrollHeight - DistFromBottom);
        if (this.DmScroll) this.DmScroll.SyncAfterLayout();
      }
    }

    AppendLiveMessage(ThreadType, ThreadId, Msg) {
      if (!Msg) return;
      const IsGroup = ThreadType === 'group';
      const IsActive = IsGroup
        ? (this.ActiveThreadType === 'group' && this.ActiveGroupId === ThreadId)
        : (this.ActiveThreadType !== 'group' && this.ActiveDmPeerId === ThreadId);
      if (!IsActive) return;

      const Box = this.El('DmMessagesBox');
      if (!Box) return;
      const EmptyEl = Box.querySelector('.empty-state');
      if (EmptyEl) EmptyEl.remove();

      const WasFollowing = this.DmScroll ? this.DmScroll.IsFollowingBottom() : true;
      Box.appendChild(this.BuildMessageBubble(Msg, IsGroup));

      if (Msg.FromMe || WasFollowing) {
        if (this.DmScroll) this.DmScroll.ScrollToBottom(false);
        else Box.scrollTop = Box.scrollHeight;
      } else if (this.DmScroll) {
        this.DmScroll.NotifyNewMessages(1);
      }
    }

    UpdateGroupHeaderStatus(GroupId) {
      const Group = this.Store.GetGroup(GroupId);
      if (!Group) return;
      const Members = Array.isArray(Group.Members) ? Group.Members : [];
      const OtherMembers = Members.filter((M) => M && M.UserId !== this.Store.UserId);
      const ActiveMembers = OtherMembers.filter((M) => {
        const Status = this.Store.GetUserStatus(M.UserId);
        return Status === 'online' || Status === 'in_game';
      });

      this.El('DmPeerAvatar').innerHTML = Social.RenderGroupAvatarHtml(Group.Avatar, 'sm');
      this.El('DmPeerName').textContent = Group.Name;

      let ActiveSummary;
      if (ActiveMembers.length > 0) {
        const Names = ActiveMembers.map((M) => {
          const Status = this.Store.GetUserStatus(M.UserId);
          return Status === 'in_game'
            ? `${M.Username} (${this.I18n.Translate('StatusInGame')})`
            : M.Username;
        }).join(', ');
        ActiveSummary = this.I18n.Translate('GroupActiveMembers', { Names });
      } else {
        ActiveSummary = this.I18n.Translate('GroupNoOneActive');
      }

      this.El('DmPeerStatus').textContent = `${Members.length}/3 · ${ActiveSummary}`;
    }

    RenderDmConversation(PeerId, Options = {}) {
      this.UpdateDmHeaderStatus(PeerId);
      this.El('BtnDmChallenge').classList.remove('hidden');
      if (this.El('BtnEditActiveGroup')) this.El('BtnEditActiveGroup').classList.add('hidden');
      if (this.El('BtnRecordDmVoice')) this.El('BtnRecordDmVoice').classList.remove('hidden');
      this.El('DmForm').classList.remove('hidden');
      const Box = this.El('DmMessagesBox');
      this.RenderMessagesList(Box, this.Store.DirectMessages[PeerId] || [], false, Options);
    }

    RenderGroupConversation(GroupId, Options = {}) {
      const Group = this.Store.GetGroup(GroupId);
      if (!Group) {
        this.ResetDmPane();
        return;
      }
      this.UpdateGroupHeaderStatus(GroupId);
      this.El('BtnDmChallenge').classList.add('hidden');
      if (this.El('BtnEditActiveGroup')) this.El('BtnEditActiveGroup').classList.remove('hidden');
      if (this.El('BtnRecordDmVoice')) this.El('BtnRecordDmVoice').classList.remove('hidden');
      if (this.El('DmOfflineBanner')) this.El('DmOfflineBanner').classList.add('hidden');
      this.El('DmForm').classList.remove('hidden');
      const Box = this.El('DmMessagesBox');
      this.RenderMessagesList(Box, this.Store.GroupMessages[GroupId] || [], true, Options);
    }

    UpdateGroupAvatarPreview() {
      const Slot = this.El('GroupAvatarPreview');
      if (Slot) Slot.innerHTML = Social.RenderGroupAvatarHtml(this.TempGroupAvatar, 'lg');
    }

    CloseAllRowMenus() {
      document.querySelectorAll('.row-menu-popover').forEach((Menu) => Menu.classList.add('hidden'));
    }

    OpenCreateGroupModal(PreselectedIds = []) {
      const Selected = new Set(PreselectedIds);
      this.GroupModalState = { Mode: 'create' };
      this.TempGroupAvatar = '';
      this.El('GroupModalTitle').textContent = this.I18n.Translate('CreateGroupTitle');
      this.El('GroupModalDesc').textContent = this.I18n.Translate('CreateGroupDesc');
      if (this.El('GroupAvatarRow')) this.El('GroupAvatarRow').classList.remove('hidden');
      if (this.El('InputGroupAvatarFile')) this.El('InputGroupAvatarFile').value = '';
      this.UpdateGroupAvatarPreview();

      const NameInput = this.El('InputGroupName');
      NameInput.value = '';
      NameInput.classList.remove('hidden');

      const ConfirmBtn = this.El('BtnConfirmGroupModal');
      ConfirmBtn.textContent = this.I18n.Translate('CreateGroupBtn');
      ConfirmBtn.classList.remove('hidden');

      const List = this.El('GroupModalList');
      List.classList.remove('hidden');
      List.innerHTML = '';

      if (this.Store.Friends.length === 0) {
        List.innerHTML = `<div class="empty-state">${this.I18n.Translate('NoFriendsLong')}</div>`;
      } else {
        const SyncCheckboxLimits = () => {
          const CheckedCount = List.querySelectorAll('input[type="checkbox"]:checked').length;
          List.querySelectorAll('input[type="checkbox"]').forEach((Box) => {
            Box.disabled = !Box.checked && CheckedCount >= 2;
          });
        };
        this.Store.Friends.forEach((Friend) => {
          const Row = document.createElement('label');
          Row.className = 'group-pick-row';
          const CheckedAttr = Selected.has(Friend.UserId) ? 'checked' : '';
          Row.innerHTML = `
            <div class="person-cell">
              ${Social.RenderAvatarHtml(Friend.Avatar, Friend.Username, 'sm')}
              <div class="person-meta"><strong>${this.RenderNameWithTag(Friend.Username, Friend.Tag, Friend.UserId)}</strong></div>
            </div>
            <input type="checkbox" value="${Social.EscapeHtml(Friend.UserId)}" ${CheckedAttr} />
          `;
          Row.querySelector('input').addEventListener('change', SyncCheckboxLimits);
          List.appendChild(Row);
        });
        SyncCheckboxLimits();
      }

      this.El('GroupModal').classList.remove('hidden');
      NameInput.focus();
    }

    OpenEditGroupModal(GroupId) {
      const Group = this.Store.GetGroup(GroupId);
      if (!Group) return;
      this.GroupModalState = { Mode: 'edit', GroupId };
      this.TempGroupAvatar = Group.Avatar || '';
      this.El('GroupModalTitle').textContent = this.I18n.Translate('EditGroupTitle');
      this.El('GroupModalDesc').textContent = this.I18n.Translate('EditGroupDesc');
      if (this.El('GroupAvatarRow')) this.El('GroupAvatarRow').classList.remove('hidden');
      if (this.El('InputGroupAvatarFile')) this.El('InputGroupAvatarFile').value = '';
      this.UpdateGroupAvatarPreview();

      const NameInput = this.El('InputGroupName');
      NameInput.value = Group.Name || '';
      NameInput.classList.remove('hidden');

      const List = this.El('GroupModalList');
      List.classList.add('hidden');
      List.innerHTML = '';

      const ConfirmBtn = this.El('BtnConfirmGroupModal');
      ConfirmBtn.textContent = this.I18n.Translate('Save');
      ConfirmBtn.classList.remove('hidden');

      this.El('GroupModal').classList.remove('hidden');
      NameInput.focus();
    }

    OpenAddFriendToGroupModal(FriendId) {
      const Friend = this.Store.Friends.find((F) => F.UserId === FriendId);
      if (!Friend) return;
      this.GroupModalState = { Mode: 'addToGroup', FriendId };
      this.El('GroupModalTitle').textContent = this.I18n.Translate('AddToGroupTitle');
      this.El('GroupModalDesc').textContent = this.I18n.Translate('AddToGroupDesc', { Name: Friend.Username });
      if (this.El('GroupAvatarRow')) this.El('GroupAvatarRow').classList.add('hidden');
      this.El('InputGroupName').classList.add('hidden');

      const ConfirmBtn = this.El('BtnConfirmGroupModal');
      ConfirmBtn.textContent = this.I18n.Translate('CreateNewGroupWith');
      ConfirmBtn.classList.remove('hidden');

      const List = this.El('GroupModalList');
      List.classList.remove('hidden');
      List.innerHTML = '';
      const Eligible = this.Store.Groups.filter((G) =>
        Array.isArray(G.Members) && G.Members.length < 3 && !G.Members.some((M) => M.UserId === FriendId)
      );

      if (Eligible.length === 0) {
        List.innerHTML = `<div class="empty-state">${this.I18n.Translate('NoEligibleGroups')}</div>`;
      } else {
        Eligible.forEach((Group) => {
          const Row = document.createElement('div');
          Row.className = 'group-pick-row';
          Row.innerHTML = `
            <div class="person-cell">
              ${Social.RenderGroupAvatarHtml(Group.Avatar, 'sm')}
              <div class="person-meta">
                <strong>${Social.EscapeHtml(Group.Name)} (${Group.Members.length}/3)</strong>
                <span>${Social.EscapeHtml(Group.Members.map((M) => M.Username).join(', '))}</span>
              </div>
            </div>
            <button type="button" class="btn-solid sm">${this.I18n.Translate('AddBtn')}</button>
          `;
          Row.querySelector('button').addEventListener('click', () => {
            this.AddMemberToGroup(Group.GroupId, Friend);
          });
          List.appendChild(Row);
        });
      }

      this.El('GroupModal').classList.remove('hidden');
    }

    OpenAddMemberToGroupModal(GroupId) {
      const Group = this.Store.GetGroup(GroupId);
      if (!Group) return;
      const Members = Array.isArray(Group.Members) ? Group.Members : [];
      if (Members.length >= 3) {
        this.ShowToast(this.I18n.Translate('ErrGroupFull'));
        return;
      }

      this.GroupModalState = { Mode: 'addMember', GroupId };
      this.El('GroupModalTitle').textContent = this.I18n.Translate('AddMemberTitle');
      this.El('GroupModalDesc').textContent = this.I18n.Translate('AddMemberDesc', { Count: Members.length });
      if (this.El('GroupAvatarRow')) this.El('GroupAvatarRow').classList.add('hidden');
      this.El('InputGroupName').classList.add('hidden');
      this.El('BtnConfirmGroupModal').classList.add('hidden');

      const MemberIds = new Set(Members.map((M) => M.UserId));
      const EligibleFriends = this.Store.Friends.filter((F) => !MemberIds.has(F.UserId));
      const List = this.El('GroupModalList');
      List.classList.remove('hidden');
      List.innerHTML = '';

      if (EligibleFriends.length === 0) {
        List.innerHTML = `<div class="empty-state">${this.I18n.Translate('NoEligibleFriends')}</div>`;
      } else {
        EligibleFriends.forEach((Friend) => {
          const Row = document.createElement('div');
          Row.className = 'group-pick-row';
          Row.innerHTML = `
            <div class="person-cell">
              ${Social.RenderAvatarHtml(Friend.Avatar, Friend.Username, 'sm')}
              <div class="person-meta"><strong>${this.RenderNameWithTag(Friend.Username, Friend.Tag, Friend.UserId)}</strong></div>
            </div>
            <button type="button" class="btn-solid sm">${this.I18n.Translate('AddBtn')}</button>
          `;
          Row.querySelector('button').addEventListener('click', () => {
            this.AddMemberToGroup(GroupId, Friend);
          });
          List.appendChild(Row);
        });
      }

      this.El('GroupModal').classList.remove('hidden');
    }

    async AddMemberToGroup(GroupId, Friend) {
      const Group = this.Store.GetGroup(GroupId);
      if (!Group || !Friend) return;
      const Res = await this.Online.AddGroupMember(GroupId, Friend.UserId, Group, Friend);
      if (Res && Res.Ok && Res.Group) {
        this.Store.UpsertGroup(Res.Group);
        this.El('GroupModal').classList.add('hidden');
        this.RenderFriendsView();
        this.RenderDmThreads();
        if (this.ActiveThreadType === 'group' && this.ActiveGroupId === GroupId) {
          this.RenderGroupConversation(GroupId);
        }
        this.ShowToast(this.I18n.Translate('GroupMemberAddedToast'));
      } else {
        this.ShowToast(this.I18n.TranslateError((Res && Res.ErrorCode) || 'UserOffline'));
      }
    }

    RenderAvatarPicker() {
      const Grid = this.El('AvatarPickerGrid');
      Grid.innerHTML = '';
      const Name = this.El('InputUsername').value || this.Store.Username || 'A';
      if (this.El('ProfileAvatarPreview')) {
        this.El('ProfileAvatarPreview').innerHTML = Social.RenderAvatarHtml(this.TempAvatar, Name, 'lg');
      }
      Social.PresetColors.forEach((_, Index) => {
        const Key = `preset:${Index}`;
        const Btn = document.createElement('button');
        Btn.type = 'button';
        Btn.className = 'avatar-opt' + (this.TempAvatar === Key ? ' active' : '');
        Btn.innerHTML = Social.RenderAvatarHtml(Key, Name);
        Btn.addEventListener('click', () => {
          this.TempAvatar = Key;
          this.RenderAvatarPicker();
        });
        Grid.appendChild(Btn);
      });
    }

    OpenProfileModal(AfterSaveAction = null) {
      this.PendingProfileAction = AfterSaveAction;
      this.El('InputUsername').value = this.Store.Username;
      this.TempAvatar = this.Store.Avatar;
      this.RenderAvatarPicker();
      this.El('ProfileModal').classList.remove('hidden');
      this.El('InputUsername').focus();
    }

    ClearPendingDmImage() {
      this.PendingDmImage = null;
      if (this.El('DmImagePreview')) this.El('DmImagePreview').classList.add('hidden');
      if (this.El('DmImagePreviewThumb')) this.El('DmImagePreviewThumb').src = '';
      if (this.El('DmImageFile')) this.El('DmImageFile').value = '';
    }

    StopVoiceStream() {
      if (this.VoiceStream) {
        this.VoiceStream.getTracks().forEach((Track) => {
          try { Track.stop(); } catch (_) {}
        });
        this.VoiceStream = null;
      }
      clearInterval(this.VoiceTimer);
      this.VoiceTimer = null;
      if (this.El('BtnRecordDmVoice')) this.El('BtnRecordDmVoice').classList.remove('recording');
    }

    StopActiveAudio() {
      if (this.ActiveAudioEl) {
        try {
          this.ActiveAudioEl.pause();
          this.ActiveAudioEl.currentTime = 0;
        } catch (_) {}
        this.ActiveAudioEl = null;
      }
      if (typeof this.ActiveAudioReset === 'function') {
        this.ActiveAudioReset();
        this.ActiveAudioReset = null;
      }
    }

    ClearPendingDmAudio() {
      this.StopActiveAudio();
      if (this.PreviewAudioEl) {
        try { this.PreviewAudioEl.pause(); } catch (_) {}
        this.PreviewAudioEl = null;
      }
      this.PendingDmAudio = null;
      this.PendingDmAudioDuration = 0;
      if (!this.VoiceRecorder || this.VoiceRecorder.state !== 'recording') {
        if (this.El('DmVoiceBar')) this.El('DmVoiceBar').classList.add('hidden');
        if (this.El('DmVoicePreviewState')) this.El('DmVoicePreviewState').classList.add('hidden');
        if (this.El('DmVoiceRecState')) this.El('DmVoiceRecState').classList.add('hidden');
      }
      const PlayBtn = this.El('BtnPreviewDmVoicePlay');
      if (PlayBtn) {
        PlayBtn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
      }
    }

    CancelVoiceRecording() {
      if (this.VoiceRecorder && this.VoiceRecorder.state === 'recording') {
        this.VoiceCancelled = true;
        try { this.VoiceRecorder.stop(); } catch (_) {}
      }
      this.VoiceRecorder = null;
      this.VoiceChunks = [];
      this.StopVoiceStream();
      if (!this.PendingDmAudio) {
        if (this.El('DmVoiceBar')) this.El('DmVoiceBar').classList.add('hidden');
        if (this.El('DmVoiceRecState')) this.El('DmVoiceRecState').classList.add('hidden');
      }
    }

    StopVoiceRecording(Cancel = false) {
      if (!this.VoiceRecorder || this.VoiceRecorder.state !== 'recording') {
        this.StopVoiceStream();
        return;
      }
      this.VoiceCancelled = Boolean(Cancel);
      try {
        this.VoiceRecorder.stop();
      } catch (_) {
        this.StopVoiceStream();
      }
    }

    async StartVoiceRecording() {
      if (this.ActiveThreadType !== 'dm' && this.ActiveThreadType !== 'group') return;
      if (this.VoiceRecorder && this.VoiceRecorder.state === 'recording') {
        this.StopVoiceRecording(false);
        return;
      }
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function' || typeof MediaRecorder === 'undefined') {
        this.ShowToast(this.I18n.Translate('ToastVoiceUnsupported'));
        return;
      }

      this.ClearPendingDmAudio();

      try {
        const Stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        this.VoiceStream = Stream;
        this.VoiceChunks = [];
        this.VoiceCancelled = false;

        const PreferredMime = this.Media ? this.Media.PickSupportedAudioMime() : '';
        let Recorder;
        try {
          const Opts = { audioBitsPerSecond: 32000 };
          if (PreferredMime) Opts.mimeType = PreferredMime;
          Recorder = new MediaRecorder(Stream, Opts);
        } catch (_) {
          Recorder = new MediaRecorder(Stream);
        }

        this.VoiceRecorder = Recorder;
        this.VoiceStartedAt = Date.now();

        Recorder.ondataavailable = (Ev) => {
          if (Ev && Ev.data && Ev.data.size > 0) {
            this.VoiceChunks.push(Ev.data);
          }
        };

        Recorder.onerror = () => {
          this.StopVoiceStream();
          this.VoiceRecorder = null;
          this.ShowToast(this.I18n.Translate('ToastVoiceError'));
        };

        Recorder.onstop = async () => {
          const WasCancelled = this.VoiceCancelled;
          const ElapsedSec = Math.max(1, Math.round((Date.now() - this.VoiceStartedAt) / 1000));
          const BlobType = (Recorder.mimeType || PreferredMime || 'audio/webm').split(';')[0];
          const Chunks = this.VoiceChunks.slice();
          this.VoiceChunks = [];
          this.VoiceRecorder = null;
          this.StopVoiceStream();

          if (WasCancelled || Chunks.length === 0 || (this.ActiveThreadType !== 'dm' && this.ActiveThreadType !== 'group')) {
            if (this.El('DmVoiceBar')) this.El('DmVoiceBar').classList.add('hidden');
            if (this.El('DmVoiceRecState')) this.El('DmVoiceRecState').classList.add('hidden');
            return;
          }

          try {
            const RawBlob = new Blob(Chunks, { type: BlobType });
            const DataUrl = await this.Media.BlobToAudioDataUrl(RawBlob);
            this.PendingDmAudio = DataUrl;
            this.PendingDmAudioDuration = Math.min(45, ElapsedSec);
            if (this.El('DmVoiceRecState')) this.El('DmVoiceRecState').classList.add('hidden');
            if (this.El('DmVoicePreviewState')) this.El('DmVoicePreviewState').classList.remove('hidden');
            if (this.El('DmVoiceBar')) this.El('DmVoiceBar').classList.remove('hidden');
            if (this.El('DmVoicePreviewLabel')) {
              this.El('DmVoicePreviewLabel').textContent = `${this.I18n.Translate('VoiceReadyHint')} (${this.FormatDuration(this.PendingDmAudioDuration)})`;
            }
          } catch (Err) {
            if (this.El('DmVoiceBar')) this.El('DmVoiceBar').classList.add('hidden');
            if (this.El('DmVoiceRecState')) this.El('DmVoiceRecState').classList.add('hidden');
            const ErrKey = Err && Err.message === 'Audio too large' ? 'ToastAudioTooLarge' : 'ToastVoiceError';
            this.ShowToast(this.I18n.Translate(ErrKey));
          }
        };

        if (this.El('DmVoicePreviewState')) this.El('DmVoicePreviewState').classList.add('hidden');
        if (this.El('DmVoiceRecState')) this.El('DmVoiceRecState').classList.remove('hidden');
        if (this.El('DmVoiceBar')) this.El('DmVoiceBar').classList.remove('hidden');
        if (this.El('DmVoiceTimer')) this.El('DmVoiceTimer').textContent = '0:00';
        if (this.El('BtnRecordDmVoice')) this.El('BtnRecordDmVoice').classList.add('recording');

        Recorder.start();
        this.VoiceTimer = setInterval(() => {
          const Sec = Math.floor((Date.now() - this.VoiceStartedAt) / 1000);
          if (this.El('DmVoiceTimer')) this.El('DmVoiceTimer').textContent = this.FormatDuration(Sec);
          if (Sec >= 45) {
            this.StopVoiceRecording(false);
          }
        }, 250);
      } catch (Err) {
        this.StopVoiceStream();
        const Denied = Err && (Err.name === 'NotAllowedError' || Err.name === 'PermissionDeniedError');
        this.ShowToast(this.I18n.Translate(Denied ? 'ToastMicDenied' : 'ToastVoiceError'));
      }
    }

    CreateVoicePlayerElement(DataUrl, DurationSec = 0) {
      const PlayIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
      const PauseIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';

      const Player = document.createElement('div');
      Player.className = 'voice-player';

      const PlayBtn = document.createElement('button');
      PlayBtn.type = 'button';
      PlayBtn.className = 'voice-play-btn';
      PlayBtn.innerHTML = PlayIcon;

      const Track = document.createElement('div');
      Track.className = 'voice-track';
      const Fill = document.createElement('div');
      Fill.className = 'voice-fill';
      Track.appendChild(Fill);

      const DurEl = document.createElement('span');
      DurEl.className = 'voice-dur';
      DurEl.textContent = this.FormatDuration(DurationSec);

      Player.appendChild(PlayBtn);
      Player.appendChild(Track);
      Player.appendChild(DurEl);

      const AudioEl = new Audio(DataUrl);
      AudioEl.preload = 'metadata';

      const ResetUi = () => {
        PlayBtn.innerHTML = PlayIcon;
        Fill.style.width = '0%';
        DurEl.textContent = this.FormatDuration(DurationSec || (Number.isFinite(AudioEl.duration) ? AudioEl.duration : 0));
      };

      AudioEl.addEventListener('loadedmetadata', () => {
        if (!DurationSec && Number.isFinite(AudioEl.duration)) {
          DurEl.textContent = this.FormatDuration(AudioEl.duration);
        }
      });

      AudioEl.addEventListener('timeupdate', () => {
        const Total = (Number.isFinite(AudioEl.duration) && AudioEl.duration > 0) ? AudioEl.duration : Math.max(1, DurationSec);
        const Pct = Math.min(100, Math.max(0, (AudioEl.currentTime / Total) * 100));
        Fill.style.width = `${Pct.toFixed(1)}%`;
        DurEl.textContent = this.FormatDuration(AudioEl.currentTime);
      });

      AudioEl.addEventListener('ended', () => {
        if (this.ActiveAudioEl === AudioEl) {
          this.ActiveAudioEl = null;
          this.ActiveAudioReset = null;
        }
        ResetUi();
      });

      PlayBtn.addEventListener('click', () => {
        if (this.ActiveAudioEl === AudioEl && !AudioEl.paused) {
          AudioEl.pause();
          PlayBtn.innerHTML = PlayIcon;
          return;
        }
        if (this.ActiveAudioEl && this.ActiveAudioEl !== AudioEl) {
          this.StopActiveAudio();
        }
        this.ActiveAudioEl = AudioEl;
        this.ActiveAudioReset = ResetUi;
        PlayBtn.innerHTML = PauseIcon;
        AudioEl.play().catch(() => {
          this.StopActiveAudio();
        });
      });

      Track.addEventListener('click', (Ev) => {
        const Total = (Number.isFinite(AudioEl.duration) && AudioEl.duration > 0) ? AudioEl.duration : 0;
        if (!Total) return;
        const Rect = Track.getBoundingClientRect();
        if (Rect.width <= 0) return;
        const Ratio = Math.min(1, Math.max(0, (Ev.clientX - Rect.left) / Rect.width));
        AudioEl.currentTime = Ratio * Total;
      });

      return Player;
    }

    TogglePreviewVoice() {
      if (!this.PendingDmAudio) return;
      const PlayBtn = this.El('BtnPreviewDmVoicePlay');
      const PlayIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
      const PauseIcon = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';

      if (this.ActiveAudioEl && this.ActiveAudioEl === this.PreviewAudioEl && !this.ActiveAudioEl.paused) {
        this.ActiveAudioEl.pause();
        if (PlayBtn) PlayBtn.innerHTML = PlayIcon;
        return;
      }

      this.StopActiveAudio();
      const AudioEl = new Audio(this.PendingDmAudio);
      this.PreviewAudioEl = AudioEl;
      this.ActiveAudioEl = AudioEl;
      this.ActiveAudioReset = () => {
        if (PlayBtn) PlayBtn.innerHTML = PlayIcon;
      };
      AudioEl.addEventListener('ended', () => {
        if (this.ActiveAudioEl === AudioEl) {
          this.ActiveAudioEl = null;
          this.ActiveAudioReset = null;
        }
        if (PlayBtn) PlayBtn.innerHTML = PlayIcon;
      });
      if (PlayBtn) PlayBtn.innerHTML = PauseIcon;
      AudioEl.play().catch(() => {
        this.StopActiveAudio();
      });
    }

    async AttachDmImageFile(FileObj) {
      if (!FileObj || !this.Media) return;
      try {
        const DataUrl = await this.Media.CompressChatImage(FileObj);
        this.PendingDmImage = DataUrl;
        if (this.El('DmImagePreviewThumb')) this.El('DmImagePreviewThumb').src = DataUrl;
        if (this.El('DmImagePreview')) this.El('DmImagePreview').classList.remove('hidden');
      } catch (_) {
        this.ShowToast(this.I18n.Translate('ToastImageError'));
      }
    }

    BindEvents() {
      document.addEventListener('click', (Event) => {
        const MenuBtn = Event.target.closest('[data-row-menu-btn]');
        if (MenuBtn) {
          Event.stopPropagation();
          const Popover = MenuBtn.parentElement.querySelector('.row-menu-popover');
          const WasHidden = Popover.classList.contains('hidden');
          this.CloseAllRowMenus();
          if (WasHidden) Popover.classList.remove('hidden');
          return;
        }

        this.CloseAllRowMenus();

        const GroupChatBtn = Event.target.closest('[data-group-chat]');
        if (GroupChatBtn) return this.OpenGroupChat(GroupChatBtn.dataset.groupChat);

        const GroupEditBtn = Event.target.closest('[data-group-edit]');
        if (GroupEditBtn) {
          return this.RequireProfile(() => this.OpenEditGroupModal(GroupEditBtn.dataset.groupEdit));
        }

        const AddToGroupBtn = Event.target.closest('[data-add-to-group]');
        if (AddToGroupBtn) {
          return this.RequireProfile(() => this.OpenAddFriendToGroupModal(AddToGroupBtn.dataset.addToGroup));
        }

        const GroupAddBtn = Event.target.closest('[data-group-add]');
        if (GroupAddBtn) {
          return this.RequireProfile(() => this.OpenAddMemberToGroupModal(GroupAddBtn.dataset.groupAdd));
        }

        const GroupLeaveBtn = Event.target.closest('[data-group-leave]');
        if (GroupLeaveBtn) {
          const GroupId = GroupLeaveBtn.dataset.groupLeave;
          const Group = this.Store.GetGroup(GroupId);
          if (!Group) return;
          this.Actions.OpenConfirmAction({
            Title: this.I18n.Translate('LeaveGroupTitle'),
            Desc: this.I18n.Translate('LeaveGroupDesc', { Name: Group.Name }),
            ConfirmText: this.I18n.Translate('ConfirmLeave'),
            Danger: true,
            OnConfirm: async () => {
              await this.Online.LeaveGroup(GroupId, Group);
              this.Store.DeleteGroup(GroupId);
              if (this.ActiveThreadType === 'group' && this.ActiveGroupId === GroupId) {
                this.ResetDmPane();
              }
              this.UpdateBadges();
              this.RenderFriendsView();
              this.RenderDmThreads();
              this.ShowToast(this.I18n.Translate('GroupLeftToast'));
            }
          });
          return;
        }

        const DmBtn = Event.target.closest('[data-dm]');
        if (DmBtn) return this.OpenDmWith(DmBtn.dataset.dm);

        const InMyMatchBtn = Event.target.closest('[data-in-my-match]');
        if (InMyMatchBtn) {
          const PeerName = InMyMatchBtn.dataset.peerName || '';
          this.ShowToast(this.I18n.Translate('ToastAlreadyInMatchWithFriend', { Name: PeerName }));
          if (typeof this.Actions.ReturnToActiveGame === 'function') {
            this.Actions.ReturnToActiveGame();
          }
          return;
        }

        const WatchBtn = Event.target.closest('[data-watch-room]');
        if (WatchBtn) {
          if (typeof this.Actions.SpectateMatch === 'function') {
            this.Actions.SpectateMatch(WatchBtn.dataset.watchRoom, WatchBtn.dataset.watchUser);
          }
          return;
        }

        const ChallengeBtn = Event.target.closest('[data-challenge]');
        if (ChallengeBtn) {
          const TargetId = ChallengeBtn.dataset.challenge;
          return this.RequireProfile(async () => {
            const Res = await this.Online.SendChallenge(TargetId, this.Game.Layout, this.Game.TimeControl);
            if (Res.Ok) this.ShowToast(this.I18n.Translate('ToastChallengeSent'));
            else this.ShowToast(this.I18n.TranslateError(Res.ErrorCode || 'UserOffline'));
          });
        }

        const AccBtn = Event.target.closest('[data-req-acc]');
        if (AccBtn) {
          const Uid = AccBtn.dataset.reqAcc;
          const ReqUser = this.Store.FriendRequests.find((R) => R.UserId === Uid);
          if (ReqUser) this.Store.AddFriend({ ...ReqUser, Status: 'online' });
          this.Store.RemoveFriendRequest(Uid);
          this.UpdateBadges();
          this.RenderFriendsView();
          this.RenderHomeDashboard();
          this.RenderDmThreads();
          this.Online.RespondFriendRequest(Uid, true).then((Res) => {
            if (Res && Res.Ok && Res.TargetStatus) {
              this.Store.UpdateFriendStatus({ UserId: Uid, Status: Res.TargetStatus });
            }
            this.RefreshFriendsStatuses();
            this.RenderDmThreads();
          });
          return;
        }

        const DecBtn = Event.target.closest('[data-req-dec]');
        if (DecBtn) {
          const Uid = DecBtn.dataset.reqDec;
          this.Store.RemoveFriendRequest(Uid);
          this.Online.RespondFriendRequest(Uid, false);
          this.UpdateBadges();
          this.RenderFriendsView();
          return;
        }

        const RemoveBtn = Event.target.closest('[data-remove-friend]');
        if (RemoveBtn) {
          const Uid = RemoveBtn.dataset.removeFriend;
          const Target = this.Store.Friends.find((F) => F.UserId === Uid);
          const DisplayName = Target ? Target.Username : '';
          this.Actions.OpenConfirmAction({
            Title: this.I18n.Translate('RemoveFriendTitle'),
            Desc: this.I18n.Translate('RemoveFriendDesc', { Name: DisplayName }),
            ConfirmText: this.I18n.Translate('ConfirmRemove'),
            Danger: true,
            OnConfirm: () => {
              this.Store.RemoveFriend(Uid);
              this.Online.RemoveFriend(Uid);
              if (this.ActiveDmPeerId === Uid) {
                this.ResetDmPane();
              }
              this.UpdateBadges();
              this.RenderFriendsView();
              this.RenderHomeDashboard();
              this.RenderDmThreads();
              this.ShowToast(this.I18n.Translate('ToastFriendRemoved'));
            }
          });
          return;
        }

        const AddBtn = Event.target.closest('[data-add-user]');
        if (AddBtn) {
          const Uid = AddBtn.dataset.addUser;
          this.RequireProfile(async () => {
            const Res = await this.Online.SendFriendRequest(Uid);
            if (Res.Ok) this.ShowToast(this.I18n.Translate('ToastFriendReqSent'));
            else this.ShowToast(this.I18n.TranslateError(Res.ErrorCode || 'UserOffline'));
          });
        }
      });

      if (this.El('BtnEditActiveGroup')) {
        this.El('BtnEditActiveGroup').addEventListener('click', () => {
          if (this.ActiveThreadType === 'group' && this.ActiveGroupId) {
            this.RequireProfile(() => this.OpenEditGroupModal(this.ActiveGroupId));
          }
        });
      }
      if (this.El('BtnResetGroupAvatar')) {
        this.El('BtnResetGroupAvatar').addEventListener('click', () => {
          this.TempGroupAvatar = '';
          this.UpdateGroupAvatarPreview();
        });
      }
      if (this.El('InputGroupAvatarFile')) {
        this.El('InputGroupAvatarFile').addEventListener('change', async (Ev) => {
          const FileObj = Ev.target.files && Ev.target.files[0];
          if (!FileObj) return;
          try {
            this.TempGroupAvatar = await Social.ResizeImageFile(FileObj);
            this.UpdateGroupAvatarPreview();
            this.ShowToast(this.I18n.Translate('ToastPhotoReady'));
          } catch (_) {
            this.ShowToast(this.I18n.Translate('ToastPhotoError'));
          }
        });
      }

      if (this.El('BtnOpenCreateGroup')) {
        this.El('BtnOpenCreateGroup').addEventListener('click', () => {
          this.RequireProfile(() => this.OpenCreateGroupModal());
        });
      }
      if (this.El('BtnCancelGroupModal')) {
        this.El('BtnCancelGroupModal').addEventListener('click', () => {
          this.El('GroupModal').classList.add('hidden');
          this.GroupModalState = null;
        });
      }
      if (this.El('BtnConfirmGroupModal')) {
        this.El('BtnConfirmGroupModal').addEventListener('click', async () => {
          const State = this.GroupModalState;
          if (!State) return;
          if (State.Mode === 'addToGroup') {
            this.OpenCreateGroupModal([State.FriendId]);
            return;
          }
          if (State.Mode === 'edit') {
            const Group = this.Store.GetGroup(State.GroupId);
            if (!Group) return;
            const NextName = this.El('InputGroupName').value.trim() || Group.Name;
            const Res = await this.Online.UpdateGroup(State.GroupId, NextName, this.TempGroupAvatar, Group);
            if (Res && Res.Ok && Res.Group) {
              this.Store.UpsertGroup(Res.Group);
              this.El('GroupModal').classList.add('hidden');
              this.RenderFriendsView();
              this.RenderDmThreads();
              if (this.ActiveThreadType === 'group' && this.ActiveGroupId === State.GroupId) {
                this.RenderGroupConversation(State.GroupId);
              }
              this.ShowToast(this.I18n.Translate('GroupUpdatedToast'));
            } else {
              this.ShowToast(this.I18n.TranslateError((Res && Res.ErrorCode) || 'UserOffline'));
            }
            return;
          }
          if (State.Mode === 'create') {
            const SelectedIds = [...this.El('GroupModalList').querySelectorAll('input[type="checkbox"]:checked')]
              .map((Box) => Box.value)
              .slice(0, 2);
            if (SelectedIds.length === 0) {
              this.ShowToast(this.I18n.Translate('ErrGroupMinMembers'));
              return;
            }
            const Hints = {};
            SelectedIds.forEach((Id) => {
              const F = this.Store.Friends.find((Item) => Item.UserId === Id);
              if (F) Hints[Id] = F;
            });
            const GroupName = this.El('InputGroupName').value.trim();
            const Res = await this.Online.CreateGroup(GroupName, SelectedIds, Hints, this.TempGroupAvatar);
            if (Res && Res.Ok && Res.Group) {
              this.Store.UpsertGroup(Res.Group);
              this.El('GroupModal').classList.add('hidden');
              this.RenderFriendsView();
              this.RenderDmThreads();
              this.ShowToast(this.I18n.Translate('GroupCreatedToast'));
            } else {
              this.ShowToast(this.I18n.TranslateError((Res && Res.ErrorCode) || 'UserOffline'));
            }
          }
        });
      }

      this.El('BtnSearchUsers').addEventListener('click', async () => {
        const Query = this.El('InputFriendSearch').value.trim();
        const Res = await this.Online.SearchUsers(Query);
        this.El('SearchResultsBlock').classList.remove('hidden');
        const Box = this.El('SearchResultsList');

        if (!Res.Ok || !Res.Users || Res.Users.length === 0) {
          Box.innerHTML = `<div class="empty-state">${this.I18n.Translate('NoMatchingPlayers')}</div>`;
          return;
        }
        Box.innerHTML = '';
        Res.Users.forEach((User) => {
          const IsFriend = this.Store.Friends.some((F) => F.UserId === User.UserId);
          const Row = document.createElement('div');
          Row.className = 'friend-mini-row';
          const SafeUid = Social.EscapeHtml(User.UserId);
          Row.innerHTML = `
            <div class="person-cell">
              ${Social.RenderAvatarHtml(User.Avatar, User.Username, 'sm')}
              <div class="person-meta"><strong>${this.RenderNameWithTag(User.Username, User.Tag, User.UserId)}</strong><span>${User.Elo}</span></div>
            </div>
            ${IsFriend
              ? `<span class="chip-btn active">${this.I18n.Translate('FriendBadge')}</span>`
              : `<button class="btn-solid sm" data-add-user="${SafeUid}">${this.I18n.Translate('AddBtn')}</button>`}
          `;
          Box.appendChild(Row);
        });
      });

      if (this.El('BtnInviteFriendLink')) {
        this.El('BtnInviteFriendLink').addEventListener('click', () => {
          this.RequireProfile(() => {
            const Url = `${location.origin}/?invite=${encodeURIComponent(this.Store.UserId)}&name=${encodeURIComponent(this.Store.Username)}&tag=${encodeURIComponent(this.Store.Tag)}`;
            this.Actions.ShareOrCopy({
              Title: 'Abalone',
              Text: this.I18n.Translate('FriendInviteDesc', { Name: `${this.Store.Username} #${this.Store.Tag}` }),
              Url,
              CopyToastKey: 'ToastFriendLinkCopied'
            });
          });
        });
      }

      if (this.El('BtnEnableChatNotify')) {
        this.El('BtnEnableChatNotify').addEventListener('click', async () => {
          const Res = await this.Notify.ToggleDesktopNotifications();
          this.UpdateChatNotifyPrompt();
          if (this.El('BtnToggleNotifications')) {
            this.El('BtnToggleNotifications').textContent = this.Notify.GetButtonLabel();
          }
          if (Res.Status === 'granted') {
            this.ShowToast(this.I18n.Translate('ToastNotifyEnabled'));
          } else if (Res.Status === 'denied') {
            this.ShowToast(this.I18n.Translate('ToastNotifyDenied'));
          }
        });
      }

      if (this.El('BtnDismissChatNotify')) {
        this.El('BtnDismissChatNotify').addEventListener('click', () => {
          this.Notify.DismissChatPrompt();
          this.UpdateChatNotifyPrompt();
        });
      }

      this.El('BtnRefreshFriends').addEventListener('click', () => this.RefreshFriendsStatuses());
      this.El('BtnDmBack').addEventListener('click', () => this.El('DmWorkspace').classList.remove('chat-open'));

      if (MessageHelper && this.El('DmMessagesBox')) {
        MessageHelper.AttachLongPressCopy(this.El('DmMessagesBox'), {
          OnCopied: () => this.ShowToast(this.I18n.Translate('ToastMessageCopied')),
          OnError: () => this.ShowToast(this.I18n.Translate('ToastCopyFailed'))
        });
        this.DmScroll = MessageHelper.CreateChatScrollController(
          this.El('DmMessagesBox'),
          this.El('BtnDmScrollBottom'),
          this.El('DmScrollUnreadBadge')
        );
      }

      this.El('BtnDmChallenge').addEventListener('click', () => {
        if (!this.ActiveDmPeerId) return;
        this.RequireProfile(async () => {
          const Res = await this.Online.SendChallenge(this.ActiveDmPeerId, this.Game.Layout, this.Game.TimeControl);
          if (Res.Ok) this.ShowToast(this.I18n.Translate('ToastChallengeSent'));
          else this.ShowToast(this.I18n.TranslateError(Res.ErrorCode || 'UserOffline'));
        });
      });

      if (this.El('BtnAttachDmImage') && this.El('DmImageFile')) {
        this.El('BtnAttachDmImage').addEventListener('click', () => this.El('DmImageFile').click());
        this.El('DmImageFile').addEventListener('change', (Ev) => {
          const FileObj = Ev.target.files && Ev.target.files[0];
          if (FileObj) this.AttachDmImageFile(FileObj);
        });
      }
      if (this.El('BtnClearDmImage')) {
        this.El('BtnClearDmImage').addEventListener('click', () => this.ClearPendingDmImage());
      }
      if (this.El('BtnRecordDmVoice')) {
        this.El('BtnRecordDmVoice').addEventListener('click', () => this.StartVoiceRecording());
      }
      if (this.El('BtnStopDmVoice')) {
        this.El('BtnStopDmVoice').addEventListener('click', () => this.StopVoiceRecording(false));
      }
      if (this.El('BtnCancelDmVoice')) {
        this.El('BtnCancelDmVoice').addEventListener('click', () => this.CancelVoiceRecording());
      }
      if (this.El('BtnPreviewDmVoicePlay')) {
        this.El('BtnPreviewDmVoicePlay').addEventListener('click', () => this.TogglePreviewVoice());
      }
      if (this.El('BtnClearDmVoice')) {
        this.El('BtnClearDmVoice').addEventListener('click', () => this.ClearPendingDmAudio());
      }
      this.El('DmInput').addEventListener('paste', (Ev) => {
        const Items = Ev.clipboardData && Ev.clipboardData.items;
        if (!Items) return;
        for (const Item of Items) {
          if (Item.type && Item.type.startsWith('image/')) {
            const FileObj = Item.getAsFile();
            if (FileObj) {
              Ev.preventDefault();
              this.AttachDmImageFile(FileObj);
              break;
            }
          }
        }
      });

      this.El('DmForm').addEventListener('submit', async (Ev) => {
        Ev.preventDefault();
        const IsGroup = this.ActiveThreadType === 'group';
        const TargetId = IsGroup ? this.ActiveGroupId : this.ActiveDmPeerId;
        const Text = this.El('DmInput').value.trim();
        const Img = this.PendingDmImage;
        const AudioData = this.PendingDmAudio;
        const AudioDuration = this.PendingDmAudioDuration || 0;
        if (!TargetId || (!Text && !Img && !AudioData)) return;

        this.RequireProfile(async () => {
          this.El('DmInput').value = '';
          this.ClearPendingDmImage();
          if (AudioData) this.ClearPendingDmAudio();
          const Res = IsGroup
            ? await this.Online.SendGroupMessage(TargetId, Text, Img, this.Store.GetGroup(TargetId), AudioData, AudioDuration)
            : await this.Online.SendDirectMessage(TargetId, Text, Img, AudioData, AudioDuration);
          if (Res.Ok) {
            const Status = Res.Queued ? 'queued' : 'sent';
            const MsgId = Res.Message && Res.Message.MsgId
              ? Res.Message.MsgId
              : ((IsGroup ? 'gm_' : 'dm_') + Date.now());
            let ImageId = null;
            if (Img && this.Media) {
              ImageId = `img_${MsgId}`;
              await this.Media.SaveImage(ImageId, Img);
            }
            let AudioId = null;
            if (AudioData && this.Media) {
              AudioId = `aud_${MsgId}`;
              await this.Media.SaveAudio(AudioId, AudioData);
            }
            if (IsGroup) {
              const NewMsg = {
                MsgId,
                FromMe: true,
                FromUserId: this.Store.UserId,
                FromUsername: this.Store.Username,
                FromTag: this.Store.Tag,
                Text,
                ImageId,
                AudioId,
                AudioDuration,
                Timestamp: (Res.Message && Res.Message.Timestamp) || Date.now()
              };
              this.Store.AppendGroupMessage(TargetId, NewMsg);
              this.AppendLiveMessage('group', TargetId, NewMsg);
            } else {
              this.Store.AppendDirectMessage(TargetId, true, Text, Date.now(), Status, MsgId, ImageId, AudioId, AudioDuration);
              const List = this.Store.DirectMessages[TargetId] || [];
              this.AppendLiveMessage('dm', TargetId, List[List.length - 1]);
            }
            this.RenderDmThreads();
            if (!IsGroup && Res.Queued) this.ShowToast(this.I18n.Translate('ToastQueuedDm'));
          } else {
            if (Text) this.El('DmInput').value = Text;
            if (Img) {
              this.PendingDmImage = Img;
              if (this.El('DmImagePreviewThumb')) this.El('DmImagePreviewThumb').src = Img;
              if (this.El('DmImagePreview')) this.El('DmImagePreview').classList.remove('hidden');
            }
            if (AudioData) {
              this.PendingDmAudio = AudioData;
              this.PendingDmAudioDuration = AudioDuration;
              if (this.El('DmVoiceRecState')) this.El('DmVoiceRecState').classList.add('hidden');
              if (this.El('DmVoicePreviewState')) this.El('DmVoicePreviewState').classList.remove('hidden');
              if (this.El('DmVoiceBar')) this.El('DmVoiceBar').classList.remove('hidden');
              if (this.El('DmVoicePreviewLabel')) {
                this.El('DmVoicePreviewLabel').textContent = `${this.I18n.Translate('VoiceReadyHint')} (${this.FormatDuration(AudioDuration)})`;
              }
            }
            if (Res.ErrorCode === 'RateLimited' || Res.ErrorCode === 'InvalidImage' || Res.ErrorCode === 'InvalidAudio') {
              this.ShowToast(this.I18n.TranslateError(Res.ErrorCode));
            } else {
              this.ShowToast(this.I18n.Translate('DmSendOfflineError'));
            }
          }
        });
      });

      this.El('InputUsername').addEventListener('input', () => {
        this.RenderAvatarPicker();
      });

      if (this.El('BtnResetAvatar')) {
        this.El('BtnResetAvatar').addEventListener('click', () => {
          this.TempAvatar = 'preset:0';
          this.RenderAvatarPicker();
        });
      }

      this.El('InputAvatarFile').addEventListener('change', async (Ev) => {
        const FileObj = Ev.target.files && Ev.target.files[0];
        if (!FileObj) return;
        try {
          this.TempAvatar = await Social.ResizeImageFile(FileObj);
          this.RenderAvatarPicker();
          this.ShowToast(this.I18n.Translate('ToastPhotoReady'));
        } catch (_) {
          this.ShowToast(this.I18n.Translate('ToastPhotoError'));
        }
      });

      this.El('BtnSaveUsername').addEventListener('click', () => {
        const Clean = this.El('InputUsername').value.trim().replace(/[<>]/g, '').slice(0, 18);
        if (!Clean) {
          this.ShowToast(this.I18n.Translate('ToastInvalidUsername'));
          return;
        }
        this.Store.SaveProfile(Clean, this.TempAvatar);
        this.UpdateProfileUi();
        this.Online.RegisterUser(this.Store.GetUserPayload());
        this.El('ProfileModal').classList.add('hidden');
        this.ShowToast(this.I18n.Translate('ToastProfileSaved'));
        if (this.PendingProfileAction) {
          const Action = this.PendingProfileAction;
          this.PendingProfileAction = null;
          Action();
        }
      });

      this.El('BtnCloseProfile').addEventListener('click', () => {
        this.PendingProfileAction = null;
        this.El('ProfileModal').classList.add('hidden');
      });
    }
  }

  Root.SocialView = SocialView;
})(typeof self !== 'undefined' ? self : this);
