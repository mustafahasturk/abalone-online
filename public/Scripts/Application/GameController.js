(function (Root) {
  'use strict';

  const Engine = Root.AbaloneEngine;
  const Bot = Root.AbaloneBot;
  const Social = Root.AbaloneSocial;

  class GameController {
    constructor(Online, Store, Sound, I18n, ViewCallbacks) {
      this.Online = Online;
      this.Store = Store;
      this.Sound = Sound;
      this.I18n = I18n;
      this.View = ViewCallbacks;

      this.Layout = 'classic';
      this.TimeControl = 0;
      this.PlayMode = 'online';
      this.BotDifficulty = 'medium';

      this.Mode = null;
      this.GameState = null;
      this.Snapshots = [];
      this.ViewIndex = null;
      this.UndoStack = [];
      this.Selected = [];
      this.MyColor = Engine.Black;
      this.IsSpectator = false;
      this.BoardFlippedOverride = null;
      this.OnlineRoom = null;
      this.LastCompletedRoomCode = null;
      this.LocalClocks = null;
      this.ClocksSyncedAt = null;
      this.ServerClockOffset = 0;
      this.SelfDisconnectedAt = null;
      this.BotThinking = false;
      this.WinRecorded = false;
      this.ReplayMeta = null;

      setInterval(() => this.OnClockTick(), 1000);
    }

    HasActiveUnfinishedGame() {
      return Boolean(this.Mode && this.Mode !== 'replay' && !this.IsSpectator && this.GameState && !this.GameState.Winner);
    }

    IsActiveCompetitiveMatch() {
      if (!this.HasActiveUnfinishedGame()) return false;
      if (this.Mode === 'online') {
        return Boolean(this.OnlineRoom && this.OnlineRoom.Players[Engine.Black] && this.OnlineRoom.Players[Engine.White]);
      }
      return true;
    }

    SetConnectionState(Connected, ServerClockOffset = 0) {
      if (Connected) {
        this.SelfDisconnectedAt = null;
        if (typeof ServerClockOffset === 'number' && !Number.isNaN(ServerClockOffset)) {
          this.ServerClockOffset = ServerClockOffset;
        }
      } else if (!this.SelfDisconnectedAt && this.Mode === 'online' && this.IsActiveCompetitiveMatch()) {
        this.SelfDisconnectedAt = Date.now();
      }
      this.View.UpdateClocksOnly();
    }

    IsBoardFlipped() {
      if (this.BoardFlippedOverride !== null) return this.BoardFlippedOverride;
      if (this.IsSpectator) return false;
      if (this.Mode === 'online' || this.Mode === 'bot' || this.Mode === 'replay') {
        return this.MyColor === Engine.Black;
      }
      return false;
    }

    FlipBoard() {
      this.BoardFlippedOverride = !this.IsBoardFlipped();
      this.View.RenderGame();
    }

    GetDisplayedSnapshot() {
      if (this.ViewIndex !== null && this.Snapshots[this.ViewIndex]) {
        return this.Snapshots[this.ViewIndex];
      }
      return {
        Board: this.GameState.Board,
        Captured: this.GameState.Captured,
        LastMove: this.GameState.LastMove
      };
    }

    IsReviewing() {
      return this.Mode === 'replay' || (this.ViewIndex !== null && this.ViewIndex < this.Snapshots.length - 1);
    }

    CanLocalPlayerAct() {
      if (!this.GameState || this.GameState.Winner || this.Mode === 'replay' || this.IsSpectator) return false;
      if (this.IsReviewing()) return false;
      if (this.Mode === 'bot') return this.GameState.Turn === this.MyColor && !this.BotThinking;
      if (this.Mode === 'online') {
        if (!this.OnlineRoom || !this.OnlineRoom.Players[Engine.Black] || !this.OnlineRoom.Players[Engine.White]) return false;
        return this.GameState.Turn === this.MyColor;
      }
      return true;
    }

    StartLocalOrBot(Mode) {
      this.Mode = Mode;
      this.MyColor = Engine.Black;
      this.IsSpectator = false;
      this.BoardFlippedOverride = null;
      this.GameState = Engine.CreateGameState(this.Layout);
      this.Snapshots = [{ Board: this.GameState.Board, Captured: { ...this.GameState.Captured }, LastMove: null }];
      this.ViewIndex = null;
      this.UndoStack = [];
      this.Selected = [];
      this.WinRecorded = false;
      this.SelfDisconnectedAt = null;
      this.LocalClocks = (Mode === 'local' && this.TimeControl > 0)
        ? { [Engine.Black]: this.TimeControl, [Engine.White]: this.TimeControl }
        : null;

      this.View.OnGameStarted(Mode, false);
    }

    OpenReplay(MatchEntry) {
      this.Mode = 'replay';
      this.ReplayMeta = MatchEntry;
      this.MyColor = MatchEntry.MyColor || Engine.Black;
      this.IsSpectator = false;
      this.BoardFlippedOverride = null;
      this.Snapshots = MatchEntry.Snapshots;
      this.ViewIndex = 0;
      this.Selected = [];
      this.GameState = {
        Board: MatchEntry.Snapshots[0].Board,
        Captured: MatchEntry.Snapshots[0].Captured,
        Turn: Engine.Black,
        Winner: 'replay',
        History: MatchEntry.History || [],
        LastMove: null
      };
      this.View.OnGameStarted('replay', false);
    }

    HandleOnlineRoomUpdate(Room) {
      if (Room && !Room.IsSpectator && Room.State && Room.State.Winner && (!this.OnlineRoom || this.OnlineRoom.Code !== Room.Code)) {
        return;
      }
      const PrevWinner = this.GameState ? this.GameState.Winner : null;
      const IsNewRoom = !this.OnlineRoom || this.OnlineRoom.Code !== Room.Code;

      this.Mode = 'online';
      this.OnlineRoom = Room;
      this.LastCompletedRoomCode = Room.Code;
      this.IsSpectator = Boolean(Room.IsSpectator);
      this.MyColor = this.IsSpectator ? null : Room.YourColor;
      if (IsNewRoom) {
        this.BoardFlippedOverride = null;
      }
      this.GameState = Room.State;
      this.ClocksSyncedAt = Date.now();
      this.SelfDisconnectedAt = null;
      if (Room.ServerNow) {
        this.ServerClockOffset = Date.now() - Room.ServerNow;
      }
      this.Selected = [];

      if (Array.isArray(Room.Snapshots) && Room.Snapshots.length > 0) {
        this.Snapshots = Room.Snapshots;
      } else if (IsNewRoom) {
        this.Snapshots = [{ Board: Room.State.Board, Captured: { ...Room.State.Captured }, LastMove: null }];
      }
      this.ViewIndex = null;

      if (Room.State.MoveCount === 0 && !Room.State.Winner) {
        this.WinRecorded = false;
      }

      const JustFinished = Boolean(Room.State.Winner && !PrevWinner);
      this.View.OnOnlineRoomSynced(Room, IsNewRoom, JustFinished);

      if (Room.State.LastMove && Room.State.MoveCount > 0) {
        if (Room.State.Winner) this.Sound.Play('win');
        else if (Room.State.LastMove.Ejected) this.Sound.Play('eject');
        else this.Sound.Play('move');
      }

      if (JustFinished) {
        if (this.IsSpectator) {
          this.View.OnGameFinished(Room.State.Winner);
        } else {
          this.FinishGame(Room.State.Winner);
        }
      }
    }

    HandleCellClick(CellKey) {
      if (!this.CanLocalPlayerAct()) return;
      const Value = this.GameState.Board[CellKey];

      if (Value === this.GameState.Turn) {
        const NextSel = Engine.ToggleSelection(this.GameState.Board, this.Selected, CellKey, this.GameState.Turn);
        if (NextSel) {
          this.Selected = NextSel;
          this.Sound.Play('select');
          this.View.RenderGame();
        }
        return;
      }

      if (this.Selected.length > 0) {
        const ValidMoves = Engine.GetValidMovesForSelection(this.GameState.Board, this.Selected, this.GameState.Turn);
        const Clicked = Engine.ParseKey(CellKey);
        for (const Move of ValidMoves) {
          const [Dx, Dy] = Engine.Directions[Move.DirIndex];
          const HitsTarget = Move.Cells.some((C) => C.Q + Dx === Clicked.Q && C.R + Dy === Clicked.R);
          if (HitsTarget) {
            this.ExecuteMove(this.Selected, Move.DirIndex);
            return;
          }
        }
        this.Selected = [];
        this.View.RenderGame();
      }
    }

    async ExecuteMove(Cells, DirIndex) {
      if (this.Mode === 'online') {
        this.Selected = [];
        this.View.RenderGame();
        const Res = await this.Online.MakeMove(Cells, DirIndex);
        if (Res && !Res.Ok && Res.ErrorCode) this.View.ShowError(Res.ErrorCode);
        return;
      }

      const NextState = Engine.ApplyMove(this.GameState, Cells, DirIndex);
      if (!NextState) return;

      this.UndoStack.push(this.GameState);
      this.GameState = NextState;
      this.Snapshots.push({
        Board: NextState.Board,
        Captured: { ...NextState.Captured },
        LastMove: NextState.LastMove
      });
      this.ViewIndex = null;
      this.Selected = [];

      if (NextState.Winner) this.Sound.Play('win');
      else if (NextState.LastMove && NextState.LastMove.Ejected) this.Sound.Play('eject');
      else this.Sound.Play('move');

      this.View.RenderGame();

      if (NextState.Winner) {
        this.FinishGame(NextState.Winner);
        return;
      }
      if (this.Mode === 'bot' && NextState.Turn !== this.MyColor) {
        this.TriggerBotMove();
      }
    }

    TriggerBotMove() {
      this.BotThinking = true;
      this.View.UpdateHudOnly();
      setTimeout(() => {
        if (this.Mode !== 'bot' || !this.GameState || this.GameState.Winner) {
          this.BotThinking = false;
          return;
        }
        const Move = Bot.ChooseMove(this.GameState, this.BotDifficulty);
        this.BotThinking = false;
        if (Move) {
          const NextState = Engine.ApplyMove(this.GameState, Move.Cells, Move.DirIndex);
          if (NextState) {
            this.GameState = NextState;
            this.Snapshots.push({
              Board: NextState.Board,
              Captured: { ...NextState.Captured },
              LastMove: NextState.LastMove
            });
            this.ViewIndex = null;
            if (NextState.Winner) this.Sound.Play('win');
            else if (NextState.LastMove && NextState.LastMove.Ejected) this.Sound.Play('eject');
            else this.Sound.Play('move');
            this.View.RenderGame();
            if (NextState.Winner) this.FinishGame(NextState.Winner);
          }
        }
      }, 320);
    }

    Undo() {
      if (this.UndoStack.length === 0) return;
      this.GameState = this.UndoStack.pop();
      this.Snapshots.pop();
      this.ViewIndex = null;
      this.Selected = [];
      this.View.RenderGame();
    }

    GoToSnapshot(Index) {
      if (this.Snapshots.length === 0) return;
      const Clamped = Math.max(0, Math.min(Index, this.Snapshots.length - 1));
      this.ViewIndex = (this.Mode !== 'replay' && Clamped === this.Snapshots.length - 1) ? null : Clamped;
      this.Selected = [];
      this.View.RenderGame();
    }

    OnClockTick() {
      if (!this.GameState || this.GameState.Winner || this.Mode === 'replay') return;
      if (this.Mode !== 'online' && this.LocalClocks) {
        const Turn = this.GameState.Turn;
        this.LocalClocks[Turn] = Math.max(0, this.LocalClocks[Turn] - 1);
        if (this.LocalClocks[Turn] <= 0) {
          this.GameState.Winner = Turn === Engine.Black ? Engine.White : Engine.Black;
          this.GameState.EndReason = 'timeout';
          this.Sound.Play('win');
          this.View.RenderGame();
          this.FinishGame(this.GameState.Winner);
          return;
        }
      }
      this.View.UpdateClocksOnly();
    }

    FinishGame(WinnerColor) {
      if (!this.WinRecorded) {
        this.WinRecorded = true;
        let Result = 'draw';
        let OppName = 'Opponent';
        let OppAvatar = 'preset:1';
        let ModeKey = 'ModeLocal';
        let BotDiff = null;

        if (this.Mode === 'online' && this.OnlineRoom) {
          const OppColor = this.MyColor === Engine.Black ? Engine.White : Engine.Black;
          const Opp = this.OnlineRoom.Players[OppColor];
          OppName = Opp ? Opp.Username : 'Opponent';
          OppAvatar = Opp ? Opp.Avatar : 'preset:1';
          ModeKey = 'ModeOnline';
          Result = WinnerColor === 'draw' ? 'draw' : (WinnerColor === this.MyColor ? 'win' : 'loss');
        } else if (this.Mode === 'bot') {
          const Profile = Social.BotProfiles[this.BotDifficulty] || Social.BotProfiles.medium;
          OppName = `${Social.GetBotName(this.BotDifficulty, this.I18n)} (${Profile.Elo})`;
          OppAvatar = `bot:${this.BotDifficulty}`;
          BotDiff = this.BotDifficulty;
          ModeKey = 'ModeBot';
          Result = WinnerColor === this.MyColor ? 'win' : 'loss';
        } else {
          Result = WinnerColor === Engine.Black ? 'win' : 'loss';
        }

        this.Store.RecordMatch({
          Opponent: OppName,
          OpponentAvatar: OppAvatar,
          BotDifficulty: BotDiff,
          ModeKey,
          TimeControl: this.Mode === 'online' && this.OnlineRoom ? this.OnlineRoom.TimeControl : (this.Mode === 'bot' ? 0 : this.TimeControl),
          Layout: this.GameState.Layout,
          Result,
          IsRanked: this.Mode === 'online',
          MoveCount: this.GameState.MoveCount,
          MyColor: this.MyColor,
          History: this.GameState.History,
          Snapshots: this.Snapshots
        });
        if (this.Mode === 'online' && this.Store.Username) {
          this.Online.RegisterUser(this.Store.GetUserPayload());
        }
      }

      this.View.OnGameFinished(WinnerColor);
    }

    ResignLocalOrBot() {
      if (!this.GameState || this.GameState.Winner) return;
      this.BotThinking = false;
      const OppColor = this.MyColor === Engine.Black ? Engine.White : Engine.Black;
      this.GameState = {
        ...this.GameState,
        Winner: OppColor,
        EndReason: 'resign'
      };
      this.Sound.Play('win');
      this.View.RenderGame();
      this.FinishGame(OppColor);
    }

    ExitGame() {
      if (this.Mode === 'online') {
        this.Online.LeaveRoom();
      }
      this.Mode = null;
      this.GameState = null;
      this.OnlineRoom = null;
      this.Snapshots = [];
      this.ViewIndex = null;
      this.BoardFlippedOverride = null;
      this.LocalClocks = null;
      this.SelfDisconnectedAt = null;
      this.Selected = [];
      this.UndoStack = [];
    }
  }

  Root.GameController = GameController;
})(typeof self !== 'undefined' ? self : this);
