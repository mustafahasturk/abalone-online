(function (Root) {
  'use strict';

  const Engine = Root.AbaloneEngine;
  const Social = Root.AbaloneSocial;
  const MessageHelper = Root.MessageHelper;

  class GameView {
    constructor(GameCtrl, Renderer, Store, I18n, Online, Media, Actions) {
      this.Game = GameCtrl;
      this.Renderer = Renderer;
      this.Store = Store;
      this.I18n = I18n;
      this.Online = Online;
      this.Media = Media;
      this.Actions = Actions;
      this.ShowToast = Actions.ShowToast;
      this.ExitToHome = Actions.ExitToHome;
      this.OpenLightbox = Actions.OpenLightbox;
      this.ActiveSideTab = 'chat';
      this.PendingResignOverride = null;
      this.PendingRoomImage = null;
      this.SentFriendRequests = new Set();
      this.ChatScroll = null;

      this.BindEvents();
    }

    El(Id) {
      return document.getElementById(Id);
    }

    FormatClock(Seconds) {
      const Safe = Math.max(0, Math.floor(Seconds));
      const Mins = Math.floor(Safe / 60);
      const Secs = Safe % 60;
      return `${String(Mins).padStart(2, '0')}:${String(Secs).padStart(2, '0')}`;
    }

    RenderCapturedSlots(Container, Count, MarbleClass) {
      Container.innerHTML = '';
      for (let Idx = 0; Idx < 6; Idx++) {
        const Slot = document.createElement('span');
        Slot.className = 'cap-slot' + (Idx < Count ? ` filled-${MarbleClass}` : '');
        Container.appendChild(Slot);
      }
    }

    RenderMovesList() {
      const List = this.El('MovesList');
      const Strip = this.El('MobileMoveStrip');
      const History = this.Game.GameState ? this.Game.GameState.History : [];
      const ActiveIdx = this.Game.ViewIndex === null ? History.length : this.Game.ViewIndex;

      if (History.length === 0) {
        List.innerHTML = `<div class="empty-state" style="grid-column:span 2">${this.I18n.Translate('NoMovesYet')}</div>`;
        if (Strip) Strip.innerHTML = `<span class="strip-empty">${this.I18n.Translate('MovesShort')}</span>`;
      } else {
        List.innerHTML = '';
        if (Strip) Strip.innerHTML = '';
        History.forEach((Notation, Idx) => {
          const SnapIdx = Idx + 1;
          const Item = document.createElement('div');
          Item.className = 'move-entry' + (ActiveIdx === SnapIdx ? ' active' : '');
          Item.innerHTML = `<span class="move-num">${SnapIdx}.</span><span>${Notation}</span>`;
          Item.addEventListener('click', () => this.Game.GoToSnapshot(SnapIdx));
          List.appendChild(Item);

          if (Strip) {
            const Chip = document.createElement('button');
            Chip.type = 'button';
            Chip.className = 'strip-chip' + (ActiveIdx === SnapIdx ? ' active' : '');
            Chip.textContent = `${SnapIdx}. ${Notation}`;
            Chip.addEventListener('click', () => this.Game.GoToSnapshot(SnapIdx));
            Strip.appendChild(Chip);
          }
        });
        if (this.Game.ViewIndex === null) {
          List.scrollTop = List.scrollHeight;
          if (Strip) Strip.scrollLeft = Strip.scrollWidth;
        }
      }

      const AtStart = ActiveIdx <= 0;
      const AtEnd = ActiveIdx >= this.Game.Snapshots.length - 1;
      this.El('BtnMoveFirst').disabled = AtStart;
      this.El('BtnMovePrev').disabled = AtStart;
      this.El('BtnMoveNext').disabled = AtEnd;
      this.El('BtnMoveLast').disabled = AtEnd;
      this.El('BtnMobilePrev').disabled = AtStart;
      this.El('BtnMobileNext').disabled = AtEnd;
    }

    ResetChat(SystemText = '') {
      this.El('ChatMessages').innerHTML = SystemText ? `<div class="chat-system">${SystemText}</div>` : '';
      this.El('MobileUnreadDot').classList.add('hidden');
      this.El('SideUnreadDot').classList.add('hidden');
      if (this.ChatScroll) this.ChatScroll.Reset();
    }

    AppendChatMessage(Msg, Silent = false) {
      const Box = this.El('ChatMessages');
      const WasFollowing = this.ChatScroll ? this.ChatScroll.IsFollowingBottom() : true;

      if (Msg.System) {
        const Div = document.createElement('div');
        Div.className = 'chat-system';
        Div.textContent = Msg.SystemCode
          ? this.I18n.TranslateSystem(Msg.SystemCode, Msg.Params || {})
          : (Msg.Text || '');
        Box.appendChild(Div);
        if (Silent || WasFollowing) {
          if (this.ChatScroll) this.ChatScroll.ScrollToBottom(false);
          else Box.scrollTop = Box.scrollHeight;
        }
        return;
      }

      const IsSpectatorMsg = Boolean(Msg.IsSpectator);
      const IsMe = (!IsSpectatorMsg && Msg.Color === this.Game.MyColor)
        || (IsSpectatorMsg && Boolean(this.Game.IsSpectator) && Msg.Username === this.Store.Username);
      const Div = document.createElement('div');
      Div.className = `chat-msg ${IsSpectatorMsg ? 'spectator' : (!IsMe ? 'opp' : 'me')}`;

      if (IsSpectatorMsg) {
        const Badge = document.createElement('span');
        Badge.className = 'spectator-tag';
        Badge.textContent = this.I18n.Translate('SpectatorLabel');
        Div.appendChild(Badge);
      }

      const Author = document.createElement('strong');
      Author.textContent = `${Msg.Username || 'Player'}: `;
      Div.appendChild(Author);

      if (Msg.Image && this.Media && this.Media.IsSafeImageDataUrl(Msg.Image)) {
        const ImgEl = document.createElement('img');
        ImgEl.className = 'chat-img';
        ImgEl.src = Msg.Image;
        ImgEl.alt = this.I18n.Translate('PhotoLabel');
        ImgEl.addEventListener('click', () => {
          if (typeof this.OpenLightbox === 'function') this.OpenLightbox(Msg.Image);
        });
        ImgEl.onload = () => {
          if (this.ChatScroll && this.ChatScroll.IsFollowingBottom()) {
            this.ChatScroll.ScrollToBottom(false);
          }
        };
        Div.appendChild(ImgEl);
      }

      if (Msg.Text) {
        Div.dataset.copyText = Msg.Text;
        Div.classList.add('msg-copyable');
        const TextNode = document.createElement('span');
        if (MessageHelper) {
          MessageHelper.RenderMessageText(TextNode, Msg.Text);
        } else {
          TextNode.textContent = Msg.Text;
        }
        Div.appendChild(TextNode);
      }

      Box.appendChild(Div);

      if (Silent || IsMe || WasFollowing) {
        if (this.ChatScroll) this.ChatScroll.ScrollToBottom(false);
        else Box.scrollTop = Box.scrollHeight;
      } else if (this.ChatScroll) {
        this.ChatScroll.NotifyNewMessages(1);
      }

      if (!Silent) {
        const DrawerOpen = this.El('GameSidePanel').classList.contains('open');
        if (Root.innerWidth <= 900 && !DrawerOpen) this.El('MobileUnreadDot').classList.remove('hidden');
        if (this.ActiveSideTab !== 'chat') this.El('SideUnreadDot').classList.remove('hidden');
      }
    }

    UpdateClocks() {
      const State = this.Game.GameState;
      if (!State || this.Game.Mode === 'replay') {
        this.El('TopClock').classList.add('hidden');
        this.El('BottomClock').classList.add('hidden');
        this.El('AbandonBanner').classList.add('hidden');
        return;
      }

      const Flipped = this.Game.IsBoardFlipped();
      const BottomColor = Flipped ? Engine.Black : Engine.White;
      const TopColor = Flipped ? Engine.White : Engine.Black;

      let Clocks = null;
      if (this.Game.Mode === 'online' && this.Game.OnlineRoom && this.Game.OnlineRoom.Clocks) {
        Clocks = { ...this.Game.OnlineRoom.Clocks };
        const BothPresent = this.Game.OnlineRoom.Players[Engine.Black] && this.Game.OnlineRoom.Players[Engine.White];
        if (BothPresent && !State.Winner && this.Game.ClocksSyncedAt) {
          const Elapsed = Math.floor((Date.now() - this.Game.ClocksSyncedAt) / 1000);
          Clocks[State.Turn] = Math.max(0, Clocks[State.Turn] - Elapsed);
        }
      } else if (this.Game.Mode !== 'online' && this.Game.LocalClocks) {
        Clocks = this.Game.LocalClocks;
      }

      if (!Clocks) {
        this.El('TopClock').classList.add('hidden');
        this.El('BottomClock').classList.add('hidden');
      } else {
        this.El('TopClock').classList.remove('hidden');
        this.El('BottomClock').classList.remove('hidden');
        this.El('TopClock').textContent = this.FormatClock(Clocks[TopColor]);
        this.El('BottomClock').textContent = this.FormatClock(Clocks[BottomColor]);
        this.El('TopClock').className = `clock-box ${State.Turn === TopColor && !State.Winner ? 'active' : ''} ${Clocks[TopColor] <= 20 ? 'low' : ''}`;
        this.El('BottomClock').className = `clock-box ${State.Turn === BottomColor && !State.Winner ? 'active' : ''} ${Clocks[BottomColor] <= 20 ? 'low' : ''}`;
      }

      if (this.Game.Mode === 'online' && this.Game.OnlineRoom && !State.Winner) {
        if (this.Game.SelfDisconnectedAt) {
          const Elapsed = Math.floor((Date.now() - this.Game.SelfDisconnectedAt) / 1000);
          const Left = Math.max(0, 15 - Elapsed);
          this.El('AbandonBanner').classList.remove('hidden');
          this.El('AbandonText').textContent = this.I18n.Translate('SelfDisconnectCountdown', { Sec: Left });
        } else {
          const OppColor = this.Game.MyColor === Engine.Black ? Engine.White : Engine.Black;
          const Opp = this.Game.OnlineRoom.Players[OppColor];
          if (Opp && !Opp.Connected && Opp.DisconnectDeadline) {
            const ServerNow = Date.now() - (this.Game.ServerClockOffset || 0);
            const Left = Math.max(0, Math.ceil((Opp.DisconnectDeadline - ServerNow) / 1000));
            this.El('AbandonBanner').classList.remove('hidden');
            this.El('AbandonText').textContent = this.I18n.Translate('AbandonCountdown', { Sec: Left });
          } else {
            this.El('AbandonBanner').classList.add('hidden');
          }
        }
      } else {
        this.El('AbandonBanner').classList.add('hidden');
      }
    }

    SyncAddFriendButton(BtnEl, Player) {
      if (!BtnEl) return;
      const CanAdd = this.Game.Mode === 'online'
        && Player
        && Player.UserId
        && Player.UserId !== this.Store.UserId
        && !this.Store.IsFriend(Player.UserId);
      BtnEl.classList.toggle('hidden', !CanAdd);
      if (!CanAdd) {
        BtnEl.dataset.targetUid = '';
        return;
      }
      BtnEl.dataset.targetUid = Player.UserId;
      const AlreadySent = this.SentFriendRequests.has(Player.UserId);
      BtnEl.disabled = AlreadySent;
      BtnEl.textContent = AlreadySent
        ? this.I18n.Translate('RequestSentShort')
        : `+ ${this.I18n.Translate('AddBtn')}`;
    }

    UpdateHud() {
      const State = this.Game.GameState;
      if (!State) return;
      const Snapshot = this.Game.GetDisplayedSnapshot();

      const Flipped = this.Game.IsBoardFlipped();
      const BottomColor = Flipped ? Engine.Black : Engine.White;
      const TopColor = Flipped ? Engine.White : Engine.Black;

      this.El('BottomMarble').className = 'marble-dot-mini ' + (BottomColor === Engine.Black ? 'black' : 'white');
      this.El('TopMarble').className = 'marble-dot-mini ' + (TopColor === Engine.Black ? 'black' : 'white');

      const IsSpectator = Boolean(this.Game.IsSpectator);
      const IsOnline = this.Game.Mode === 'online';
      const IsBot = this.Game.Mode === 'bot';
      const IsLocal = this.Game.Mode === 'local';
      const IsReplay = this.Game.Mode === 'replay';
      const Room = this.Game.OnlineRoom;
      const BothOnline = IsOnline && Room && Room.Players[Engine.Black] && Room.Players[Engine.White];

      this.El('RoomBanner').classList.toggle('hidden', IsSpectator || !IsOnline || Boolean(BothOnline));
      const SpecBanner = this.El('SpectatorBanner');
      const SpecBannerText = this.El('SpectatorBannerText');
      if (SpecBanner && SpecBannerText) {
        const SpecCount = Room && Room.SpectatorCount ? Room.SpectatorCount : 0;
        const ShowSpecBanner = IsOnline && (IsSpectator || SpecCount > 0);
        SpecBanner.classList.toggle('hidden', !ShowSpecBanner);
        if (ShowSpecBanner) {
          SpecBannerText.textContent = IsSpectator
            ? this.I18n.Translate('SpectatingBanner', { Count: Math.max(1, SpecCount) })
            : this.I18n.Translate('SpectatorsWatching', { Count: SpecCount });
        }
      }

      if (IsOnline && Room) {
        const TopPlayer = Room.Players[TopColor];
        const BottomPlayer = Room.Players[BottomColor];
        const FormatOnlineSub = (Player, Color) => {
          if (!Player) return this.I18n.Translate('ShareInviteLink');
          if (State.Winner) return this.I18n.Translate('GameEnded');
          if (!Player.Connected) return this.I18n.Translate('Disconnected');
          const IsMe = !IsSpectator && Color === this.Game.MyColor;
          if (State.Turn === Color) return this.I18n.Translate(IsMe ? 'YourTurn' : 'TheirTurn');
          return this.I18n.Translate(IsMe ? 'Waiting' : 'Ready');
        };
        this.El('TopAvatarSlot').innerHTML = TopPlayer ? Social.RenderAvatarHtml(TopPlayer.Avatar, TopPlayer.Username, 'sm') : '';
        this.El('BottomAvatarSlot').innerHTML = BottomPlayer ? Social.RenderAvatarHtml(BottomPlayer.Avatar, BottomPlayer.Username, 'sm') : '';
        this.El('TopName').textContent = TopPlayer ? `${TopPlayer.Username} (${TopPlayer.Elo || 1000})` : this.I18n.Translate('WaitingOpponent');
        this.El('TopSub').textContent = FormatOnlineSub(TopPlayer, TopColor);
        this.El('BottomName').textContent = BottomPlayer ? `${BottomPlayer.Username} (${BottomPlayer.Elo || 1000})` : this.I18n.Translate('You');
        this.El('BottomSub').textContent = FormatOnlineSub(BottomPlayer, BottomColor);
        this.SyncAddFriendButton(this.El('BtnAddTopPlayer'), TopPlayer);
        this.SyncAddFriendButton(this.El('BtnAddBottomPlayer'), BottomPlayer);

        const OppOfferedDraw = !IsSpectator && Room.DrawOffer && Room.DrawOffer !== this.Game.MyColor && !State.Winner;
        this.El('DrawBanner').classList.toggle('hidden', !OppOfferedDraw);
      } else if (IsBot) {
        this.SyncAddFriendButton(this.El('BtnAddTopPlayer'), null);
        this.SyncAddFriendButton(this.El('BtnAddBottomPlayer'), null);
        const BotProfile = Social.BotProfiles[this.Game.BotDifficulty] || Social.BotProfiles.medium;
        const MyColor = this.Game.MyColor;
        const BotColor = MyColor === Engine.Black ? Engine.White : Engine.Black;
        const MyLabel = this.Store.Username || this.I18n.Translate('You');
        const PlayersByColor = {
          [MyColor]: {
            AvatarHtml: Social.RenderAvatarHtml(this.Store.Avatar, MyLabel, 'sm'),
            Name: MyLabel,
            Sub: State.Turn === MyColor ? this.I18n.Translate('YourTurn') : this.I18n.Translate('TheirTurn')
          },
          [BotColor]: {
            AvatarHtml: Social.RenderBotAvatarHtml(this.Game.BotDifficulty, 'sm'),
            Name: `${Social.GetBotName(this.Game.BotDifficulty, this.I18n)} (${BotProfile.Elo})`,
            Sub: this.Game.BotThinking ? this.I18n.Translate('BotThinking') : this.I18n.Translate('Ready')
          }
        };
        const TopSide = PlayersByColor[TopColor];
        const BottomSide = PlayersByColor[BottomColor];
        this.El('TopAvatarSlot').innerHTML = TopSide.AvatarHtml;
        this.El('TopName').textContent = TopSide.Name;
        this.El('TopSub').textContent = TopSide.Sub;
        this.El('BottomAvatarSlot').innerHTML = BottomSide.AvatarHtml;
        this.El('BottomName').textContent = BottomSide.Name;
        this.El('BottomSub').textContent = BottomSide.Sub;
        this.El('DrawBanner').classList.add('hidden');
      } else if (IsReplay) {
        const Meta = this.Game.ReplayMeta;
        this.SyncAddFriendButton(this.El('BtnAddTopPlayer'), null);
        this.SyncAddFriendButton(this.El('BtnAddBottomPlayer'), null);
        const MyColor = Meta.MyColor || Engine.Black;
        const OppColor = MyColor === Engine.Black ? Engine.White : Engine.Black;
        const MyLabel = this.Store.Username || this.I18n.Translate('You');
        const IsBotReplay = Boolean(Meta.BotDifficulty || (Meta.OpponentAvatar && Meta.OpponentAvatar.startsWith('bot:')));
        const BotDiff = Meta.BotDifficulty || (IsBotReplay ? Meta.OpponentAvatar.split(':')[1] : null);
        const OppName = BotDiff
          ? `${Social.GetBotName(BotDiff, this.I18n)} (${(Social.BotProfiles[BotDiff] || Social.BotProfiles.medium).Elo})`
          : Meta.Opponent;
        const OppAv = BotDiff
          ? Social.RenderBotAvatarHtml(BotDiff, 'sm')
          : Social.RenderAvatarHtml(Meta.OpponentAvatar, OppName, 'sm');
        const PlayersByColor = {
          [MyColor]: {
            AvatarHtml: Social.RenderAvatarHtml(this.Store.Avatar, MyLabel, 'sm'),
            Name: MyLabel,
            Sub: Meta.DateLabel
          },
          [OppColor]: {
            AvatarHtml: OppAv,
            Name: OppName,
            Sub: this.I18n.Translate('MatchRecordLabel')
          }
        };
        const TopSide = PlayersByColor[TopColor];
        const BottomSide = PlayersByColor[BottomColor];
        this.El('TopAvatarSlot').innerHTML = TopSide.AvatarHtml;
        this.El('TopName').textContent = TopSide.Name;
        this.El('TopSub').textContent = TopSide.Sub;
        this.El('BottomAvatarSlot').innerHTML = BottomSide.AvatarHtml;
        this.El('BottomName').textContent = BottomSide.Name;
        this.El('BottomSub').textContent = BottomSide.Sub;
        this.El('DrawBanner').classList.add('hidden');
      } else {
        this.SyncAddFriendButton(this.El('BtnAddTopPlayer'), null);
        this.SyncAddFriendButton(this.El('BtnAddBottomPlayer'), null);
        this.El('TopAvatarSlot').innerHTML = '';
        this.El('BottomAvatarSlot').innerHTML = '';
        this.El('TopName').textContent = TopColor === Engine.Black ? this.I18n.Translate('BlackPlayer') : this.I18n.Translate('WhitePlayer');
        this.El('TopSub').textContent = State.Turn === TopColor ? this.I18n.Translate('TheirTurn') : this.I18n.Translate('Waiting');
        this.El('BottomName').textContent = BottomColor === Engine.Black ? this.I18n.Translate('BlackPlayer') : this.I18n.Translate('WhitePlayer');
        this.El('BottomSub').textContent = State.Turn === BottomColor ? this.I18n.Translate('YourTurn') : this.I18n.Translate('Waiting');
        this.El('DrawBanner').classList.add('hidden');
      }

      this.El('TopPlayerBar').classList.toggle('active-turn', !IsReplay && State.Turn === TopColor && !State.Winner);
      this.El('BottomPlayerBar').classList.toggle('active-turn', !IsReplay && State.Turn === BottomColor && !State.Winner);

      this.RenderCapturedSlots(this.El('TopCaptured'), Snapshot.Captured[TopColor], BottomColor === Engine.Black ? 'black' : 'white');
      this.RenderCapturedSlots(this.El('BottomCaptured'), Snapshot.Captured[BottomColor], TopColor === Engine.Black ? 'black' : 'white');

      const IsFinished = Boolean(State.Winner);
      this.El('BtnUndo').classList.toggle('hidden', !(IsBot || IsLocal) || this.Game.UndoStack.length === 0 || IsFinished);
      this.El('BtnRestartLocal').classList.toggle('hidden', !(IsBot || IsLocal));
      this.El('BtnOfferDraw').classList.toggle('hidden', IsSpectator || !BothOnline || this.Online.Mode !== 'socket' || IsFinished);
      this.El('BtnResign').classList.toggle('hidden', IsSpectator || !(BothOnline || (IsBot && !IsFinished)) || IsFinished);
      this.El('BtnEndLocal').classList.toggle('hidden', !IsLocal || IsFinished);
      this.El('BtnExitFinished').classList.toggle('hidden', !(IsSpectator || IsReplay || IsFinished || (IsOnline && !BothOnline)));

      const HideFlip = IsLocal && Root.innerWidth <= 900;
      this.El('BtnFlipBoard').classList.toggle('hidden', HideFlip);

      this.El('ChatForm').classList.toggle('hidden', !IsOnline);
      this.El('QuickPhrases').classList.toggle('hidden', !IsOnline || IsSpectator);
      if (!IsOnline) this.ClearPendingRoomImage();

      this.UpdateClocks();
    }

    RenderAll() {
      this.Renderer.RenderActiveBoard();
      this.UpdateHud();
      this.RenderMovesList();
    }

    ShowWinModal(WinnerColor) {
      const IsOnline = this.Game.Mode === 'online';
      const IsBot = this.Game.Mode === 'bot';
      const IsSpectator = Boolean(this.Game.IsSpectator);
      const Reason = this.Game.GameState ? this.Game.GameState.EndReason : null;

      if (WinnerColor === 'draw') {
        this.El('WinTitle').textContent = this.I18n.Translate('DrawResult');
        this.El('WinDesc').textContent = this.I18n.Translate('DrawAgreed');
      } else if (IsSpectator) {
        this.El('WinTitle').textContent = this.I18n.Translate(WinnerColor === Engine.Black ? 'BlackWon' : 'WhiteWon');
        this.El('WinDesc').textContent = this.I18n.Translate('SixMarblesEjected');
      } else if (IsOnline || IsBot) {
        const DidWin = WinnerColor === this.Game.MyColor;
        this.El('WinTitle').textContent = this.I18n.Translate(DidWin ? 'YouWon' : 'YouLost');
        if (Reason === 'resign') this.El('WinDesc').textContent = this.I18n.Translate(DidWin ? 'WinByResign' : 'LossByResign');
        else if (Reason === 'abandon') this.El('WinDesc').textContent = this.I18n.Translate(DidWin ? 'WinByAbandon' : 'LossByAbandon');
        else if (Reason === 'timeout') this.El('WinDesc').textContent = this.I18n.Translate(DidWin ? 'WinByTimeout' : 'LossByTimeout');
        else this.El('WinDesc').textContent = this.I18n.Translate(DidWin ? 'WinByEject' : 'LossByEject');
      } else {
        this.El('WinTitle').textContent = this.I18n.Translate(WinnerColor === Engine.Black ? 'BlackWon' : 'WhiteWon');
        this.El('WinDesc').textContent = this.I18n.Translate(Reason === 'timeout' ? 'LossByTimeout' : 'SixMarblesEjected');
      }

      this.SetWinRematchStatus('');
      this.El('BtnRematch').classList.toggle('hidden', IsSpectator);
      this.El('BtnRematch').textContent = this.I18n.Translate('Rematch');
      this.El('BtnRematch').disabled = false;
      this.El('WinModal').classList.remove('hidden');
    }

    SetWinRematchStatus(Message = '') {
      const StatusEl = this.El('WinRematchStatus');
      if (!StatusEl) return;
      StatusEl.textContent = Message;
      StatusEl.classList.toggle('hidden', !Message);
    }

    OpenResignConfirm(ContextOverride = null) {
      this.PendingResignOverride = ContextOverride;
      if (ContextOverride) {
        this.El('ResignModalTitle').textContent = ContextOverride.Title;
        this.El('ResignModalDesc').textContent = ContextOverride.Desc;
        this.El('BtnConfirmResign').textContent = ContextOverride.ConfirmText;
      } else if (this.Game.Mode === 'local') {
        this.El('ResignModalTitle').textContent = this.I18n.Translate('EndLocalTitle');
        this.El('ResignModalDesc').textContent = this.I18n.Translate('EndLocalDesc');
        this.El('BtnConfirmResign').textContent = this.I18n.Translate('ConfirmEndLocal');
      } else {
        this.El('ResignModalTitle').textContent = this.I18n.Translate('ResignTitle');
        this.El('ResignModalDesc').textContent = this.I18n.Translate('ResignDesc');
        this.El('BtnConfirmResign').textContent = this.I18n.Translate('ConfirmResign');
      }
      this.El('ResignModal').classList.remove('hidden');
    }

    SetActiveSideTab(TabName) {
      this.ActiveSideTab = TabName;
      document.querySelectorAll('.side-tab').forEach((Tab) => Tab.classList.toggle('active', Tab.dataset.side === TabName));
      this.El('SideChatBody').classList.toggle('hidden', TabName !== 'chat');
      this.El('SideMovesBody').classList.toggle('hidden', TabName !== 'moves');
      if (TabName === 'chat') {
        this.El('SideUnreadDot').classList.add('hidden');
        if (this.ChatScroll) this.ChatScroll.SyncAfterLayout();
      }
    }

    ClearPendingRoomImage() {
      this.PendingRoomImage = null;
      if (this.El('RoomImagePreview')) this.El('RoomImagePreview').classList.add('hidden');
      if (this.El('RoomImagePreviewThumb')) this.El('RoomImagePreviewThumb').src = '';
      if (this.El('RoomImageFile')) this.El('RoomImageFile').value = '';
    }

    async AttachRoomImageFile(FileObj) {
      if (!FileObj || !this.Media) return;
      try {
        const DataUrl = await this.Media.CompressChatImage(FileObj);
        this.PendingRoomImage = DataUrl;
        if (this.El('RoomImagePreviewThumb')) this.El('RoomImagePreviewThumb').src = DataUrl;
        if (this.El('RoomImagePreview')) this.El('RoomImagePreview').classList.remove('hidden');
      } catch (_) {
        this.ShowToast(this.I18n.Translate('ToastImageError'));
      }
    }

    ConfirmAndRestart() {
      if (this.Game.GameState && this.Game.GameState.MoveCount > 0 && !this.Game.GameState.Winner) {
        this.Actions.OpenConfirmAction({
          Title: this.I18n.Translate('RestartConfirmTitle'),
          Desc: this.I18n.Translate('RestartConfirmDesc'),
          ConfirmText: this.I18n.Translate('ConfirmRestart'),
          Danger: true,
          OnConfirm: () => this.Game.StartLocalOrBot(this.Game.Mode)
        });
        return;
      }
      this.Game.StartLocalOrBot(this.Game.Mode);
    }

    BindEvents() {
      this.El('BtnExitFinished').addEventListener('click', () => this.ExitToHome());
      this.El('BtnWinNewGame').addEventListener('click', () => {
        this.El('WinModal').classList.add('hidden');
        this.Actions.OpenNewGame();
      });
      this.El('BtnInspectBoard').addEventListener('click', () => this.El('WinModal').classList.add('hidden'));
      this.El('BtnFlipBoard').addEventListener('click', () => this.Game.FlipBoard());

      this.El('BtnMobileBack').addEventListener('click', () => {
        const State = this.Game.GameState;
        const IsAlive = !this.Game.IsSpectator && State && !State.Winner && this.Game.Mode !== 'replay';
        const Room = this.Game.OnlineRoom;
        const BothOnline = this.Game.Mode === 'online' && Room && Room.Players[Engine.Black] && Room.Players[Engine.White];
        if (IsAlive && (BothOnline || this.Game.Mode === 'bot' || this.Game.Mode === 'local')) {
          this.OpenResignConfirm();
        } else {
          this.ExitToHome();
        }
      });

      const HandleInGameAddFriend = (BtnEl) => {
        const TargetUid = BtnEl && BtnEl.dataset.targetUid;
        if (!TargetUid) return;
        this.Actions.RequireProfile(async () => {
          const Res = await this.Online.SendFriendRequest(TargetUid);
          if (Res && Res.Ok) {
            this.SentFriendRequests.add(TargetUid);
            this.UpdateHud();
            this.ShowToast(this.I18n.Translate('ToastFriendReqSent'));
          } else {
            this.ShowToast(this.I18n.TranslateError((Res && Res.ErrorCode) || 'UserOffline'));
          }
        });
      };
      if (this.El('BtnAddTopPlayer')) {
        this.El('BtnAddTopPlayer').addEventListener('click', () => HandleInGameAddFriend(this.El('BtnAddTopPlayer')));
      }
      if (this.El('BtnAddBottomPlayer')) {
        this.El('BtnAddBottomPlayer').addEventListener('click', () => HandleInGameAddFriend(this.El('BtnAddBottomPlayer')));
      }

      this.El('BtnResign').addEventListener('click', () => this.OpenResignConfirm());
      this.El('BtnEndLocal').addEventListener('click', () => this.OpenResignConfirm());
      this.El('BtnCancelResign').addEventListener('click', () => {
        this.PendingResignOverride = null;
        this.El('ResignModal').classList.add('hidden');
      });
      this.El('BtnConfirmResign').addEventListener('click', () => {
        this.El('ResignModal').classList.add('hidden');
        const Override = this.PendingResignOverride;
        this.PendingResignOverride = null;
        if (Override && typeof Override.OnConfirm === 'function') {
          Override.OnConfirm();
          return;
        }
        if (this.Game.Mode === 'online') this.Online.Resign();
        else if (this.Game.Mode === 'bot') this.Game.ResignLocalOrBot();
        else this.ExitToHome();
      });

      this.El('BtnOfferDraw').addEventListener('click', () => this.El('DrawConfirmModal').classList.remove('hidden'));
      this.El('BtnCancelDrawOffer').addEventListener('click', () => this.El('DrawConfirmModal').classList.add('hidden'));
      this.El('BtnConfirmDrawOffer').addEventListener('click', () => {
        this.El('DrawConfirmModal').classList.add('hidden');
        this.Online.OfferDraw();
      });
      this.El('BtnAcceptDraw').addEventListener('click', () => this.Online.RespondDraw(true));
      this.El('BtnDeclineDraw').addEventListener('click', () => this.Online.RespondDraw(false));

      this.El('BtnMobileOptions').addEventListener('click', () => {
        const State = this.Game.GameState;
        const IsSpectator = Boolean(this.Game.IsSpectator);
        const IsLocal = this.Game.Mode === 'local';
        const IsBot = this.Game.Mode === 'bot';
        const IsOnline = this.Game.Mode === 'online';
        const IsReplay = this.Game.Mode === 'replay';
        const Room = this.Game.OnlineRoom;
        const BothOnline = IsOnline && Room && Room.Players[Engine.Black] && Room.Players[Engine.White];
        const GameAlive = Boolean(State && !State.Winner && !IsReplay && !IsSpectator);

        this.El('OptOfferDraw').classList.toggle('hidden', IsSpectator || !BothOnline || this.Online.Mode !== 'socket' || !GameAlive);
        this.El('OptResign').classList.toggle('hidden', IsSpectator || !(BothOnline || (IsBot && GameAlive)) || !GameAlive);
        this.El('OptUndo').classList.toggle('hidden', !(IsBot || IsLocal) || this.Game.UndoStack.length === 0 || !GameAlive);
        this.El('OptRestart').classList.toggle('hidden', !(IsBot || IsLocal));
        this.El('OptEndLocal').classList.toggle('hidden', !IsLocal || !GameAlive);
        this.El('OptExit').classList.toggle('hidden', !(IsSpectator || IsReplay || !GameAlive || (IsOnline && !BothOnline)));
        this.El('MobileOptionsModal').classList.remove('hidden');
      });

      this.El('BtnCloseMobileOptions').addEventListener('click', () => this.El('MobileOptionsModal').classList.add('hidden'));
      this.El('OptOfferDraw').addEventListener('click', () => {
        this.El('MobileOptionsModal').classList.add('hidden');
        this.El('DrawConfirmModal').classList.remove('hidden');
      });
      this.El('OptResign').addEventListener('click', () => {
        this.El('MobileOptionsModal').classList.add('hidden');
        this.OpenResignConfirm();
      });
      this.El('OptEndLocal').addEventListener('click', () => {
        this.El('MobileOptionsModal').classList.add('hidden');
        this.OpenResignConfirm();
      });
      this.El('OptUndo').addEventListener('click', () => {
        this.El('MobileOptionsModal').classList.add('hidden');
        this.Game.Undo();
      });
      this.El('OptRestart').addEventListener('click', () => {
        this.El('MobileOptionsModal').classList.add('hidden');
        this.ConfirmAndRestart();
      });
      this.El('OptShowRules').addEventListener('click', () => {
        this.El('MobileOptionsModal').classList.add('hidden');
        this.El('RulesModal').classList.remove('hidden');
      });
      this.El('OptExit').addEventListener('click', () => {
        this.El('MobileOptionsModal').classList.add('hidden');
        this.ExitToHome();
      });

      this.El('BtnMobileChat').addEventListener('click', () => {
        this.SetActiveSideTab('chat');
        this.El('GameSidePanel').classList.add('open');
        this.El('MobileUnreadDot').classList.add('hidden');
      });
      this.El('BtnCloseDrawer').addEventListener('click', () => this.El('GameSidePanel').classList.remove('open'));

      if (MessageHelper && this.El('ChatMessages')) {
        MessageHelper.AttachLongPressCopy(this.El('ChatMessages'), {
          OnCopied: () => this.ShowToast(this.I18n.Translate('ToastMessageCopied')),
          OnError: () => this.ShowToast(this.I18n.Translate('ToastCopyFailed'))
        });
        this.ChatScroll = MessageHelper.CreateChatScrollController(
          this.El('ChatMessages'),
          this.El('BtnRoomScrollBottom'),
          this.El('RoomScrollUnreadBadge')
        );
      }

      document.querySelectorAll('.side-tab').forEach((Tab) => {
        Tab.addEventListener('click', () => this.SetActiveSideTab(Tab.dataset.side));
      });

      this.El('BtnMobilePrev').addEventListener('click', () => {
        const Cur = this.Game.ViewIndex === null ? this.Game.Snapshots.length - 1 : this.Game.ViewIndex;
        this.Game.GoToSnapshot(Cur - 1);
      });
      this.El('BtnMobileNext').addEventListener('click', () => {
        const Cur = this.Game.ViewIndex === null ? this.Game.Snapshots.length - 1 : this.Game.ViewIndex;
        this.Game.GoToSnapshot(Cur + 1);
      });
      this.El('BtnMoveFirst').addEventListener('click', () => this.Game.GoToSnapshot(0));
      this.El('BtnMovePrev').addEventListener('click', () => {
        const Cur = this.Game.ViewIndex === null ? this.Game.Snapshots.length - 1 : this.Game.ViewIndex;
        this.Game.GoToSnapshot(Cur - 1);
      });
      this.El('BtnMoveNext').addEventListener('click', () => {
        const Cur = this.Game.ViewIndex === null ? this.Game.Snapshots.length - 1 : this.Game.ViewIndex;
        this.Game.GoToSnapshot(Cur + 1);
      });
      this.El('BtnMoveLast').addEventListener('click', () => this.Game.GoToSnapshot(this.Game.Snapshots.length - 1));

      if (this.El('BtnAttachRoomImage') && this.El('RoomImageFile')) {
        this.El('BtnAttachRoomImage').addEventListener('click', () => this.El('RoomImageFile').click());
        this.El('RoomImageFile').addEventListener('change', (Ev) => {
          const FileObj = Ev.target.files && Ev.target.files[0];
          if (FileObj) this.AttachRoomImageFile(FileObj);
        });
      }
      if (this.El('BtnClearRoomImage')) {
        this.El('BtnClearRoomImage').addEventListener('click', () => this.ClearPendingRoomImage());
      }
      this.El('ChatInput').addEventListener('paste', (Ev) => {
        const Items = Ev.clipboardData && Ev.clipboardData.items;
        if (!Items) return;
        for (const Item of Items) {
          if (Item.type && Item.type.startsWith('image/')) {
            const FileObj = Item.getAsFile();
            if (FileObj) {
              Ev.preventDefault();
              this.AttachRoomImageFile(FileObj);
              break;
            }
          }
        }
      });

      this.El('ChatForm').addEventListener('submit', async (Ev) => {
        Ev.preventDefault();
        const Val = this.El('ChatInput').value.trim();
        const Img = this.PendingRoomImage;
        if (!Val && !Img) return;

        this.El('ChatInput').value = '';
        this.ClearPendingRoomImage();
        const Res = await this.Online.SendRoomChat(Val, Img);
        if (Res && !Res.Ok) {
          if (Val) this.El('ChatInput').value = Val;
          if (Img) {
            this.PendingRoomImage = Img;
            if (this.El('RoomImagePreviewThumb')) this.El('RoomImagePreviewThumb').src = Img;
            if (this.El('RoomImagePreview')) this.El('RoomImagePreview').classList.remove('hidden');
          }
          if (Res.ErrorCode) this.ShowToast(this.I18n.TranslateError(Res.ErrorCode));
        }
      });

      document.querySelectorAll('.phrase-chip').forEach((Chip) => {
        Chip.addEventListener('click', () => {
          const Input = this.El('ChatInput');
          const Current = Input.value.trim();
          Input.value = Current ? `${Current} ${Chip.textContent}` : Chip.textContent;
          Input.focus();
        });
      });

      this.El('BtnUndo').addEventListener('click', () => this.Game.Undo());
      this.El('BtnRestartLocal').addEventListener('click', () => this.ConfirmAndRestart());

      this.El('BtnRematch').addEventListener('click', async () => {
        if (this.Game.Mode === 'online') {
          this.SetWinRematchStatus('');
          const Res = await this.Online.RequestRematch(this.Game.LastCompletedRoomCode);
          if (Res && !Res.Ok && Res.ErrorCode) {
            const ErrMsg = this.I18n.TranslateError(Res.ErrorCode);
            this.SetWinRematchStatus(ErrMsg);
            this.ShowToast(ErrMsg);
          } else if (Res && !Res.AutoAccepted) {
            this.El('BtnRematch').textContent = this.I18n.Translate('WaitingReply');
            this.El('BtnRematch').disabled = true;
            this.ShowToast(this.I18n.Translate('ToastRematchSent'));
          }
        } else {
          this.Game.StartLocalOrBot(this.Game.Mode);
        }
      });

      this.El('BtnCopyInvite').addEventListener('click', async () => {
        const Code = this.El('BannerRoomCode').textContent;
        const Url = `${location.origin}/?room=${Code}`;
        try {
          await navigator.clipboard.writeText(Url);
          this.ShowToast(this.I18n.Translate('ToastInviteCopied'));
        } catch (_) {
          this.ShowToast(Code);
        }
      });

      if (this.El('BtnShareInvite')) {
        this.El('BtnShareInvite').addEventListener('click', () => {
          const Code = this.El('BannerRoomCode').textContent;
          this.Actions.ShareOrCopy({
            Title: 'Abalone',
            Text: `${this.I18n.Translate('RoomCodeLabel')} ${Code}`,
            Url: `${location.origin}/?room=${Code}`,
            CopyToastKey: 'ToastInviteCopied'
          });
        });
      }
    }
  }

  Root.GameView = GameView;
})(typeof self !== 'undefined' ? self : this);
