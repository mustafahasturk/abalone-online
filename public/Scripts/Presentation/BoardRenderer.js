(function (Root) {
  'use strict';

  const Engine = Root.AbaloneEngine;
  const HexSize = 25;
  const Sqrt3 = Math.sqrt(3);

  class BoardRenderer {
    constructor(SvgBoard, SvgPreview, GameCtrl) {
      this.SvgBoard = SvgBoard;
      this.SvgPreview = SvgPreview;
      this.Game = GameCtrl;
      this.DragStart = null;
      this.BindSwipeEvents();
    }

    AxialToPixel(Q, R, Flipped) {
      let X = HexSize * Sqrt3 * (Q + R / 2);
      let Y = HexSize * 1.5 * R;
      if (Flipped) { X = -X; Y = -Y; }
      return { X, Y };
    }

    CreateSvgElement(Tag, Attrs = {}) {
      const El = document.createElementNS('http://www.w3.org/2000/svg', Tag);
      for (const [Key, Value] of Object.entries(Attrs)) {
        El.setAttribute(Key, Value);
      }
      return El;
    }

    AppendMarbleDefs(SvgTarget, Prefix) {
      const Defs = this.CreateSvgElement('defs');
      Defs.innerHTML = `
        <radialGradient id="${Prefix}Black" cx="34%" cy="28%" r="68%">
          <stop offset="0%" stop-color="#64748b"/>
          <stop offset="35%" stop-color="#1e2430"/>
          <stop offset="100%" stop-color="#05070a"/>
        </radialGradient>
        <radialGradient id="${Prefix}White" cx="34%" cy="28%" r="68%">
          <stop offset="0%" stop-color="#ffffff"/>
          <stop offset="55%" stop-color="#e2e8f0"/>
          <stop offset="100%" stop-color="#94a3b8"/>
        </radialGradient>
        <filter id="${Prefix}Shadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="3" stdDeviation="2.5" flood-color="#000" flood-opacity="0.45"/>
        </filter>
      `;
      SvgTarget.appendChild(Defs);
    }

    DrawHexagonFrame(SvgTarget) {
      const OuterRadius = 232;
      const Points = [];
      for (let Idx = 0; Idx < 6; Idx++) {
        const Angle = (Math.PI / 180) * (60 * Idx);
        Points.push(`${(OuterRadius * Math.cos(Angle)).toFixed(1)},${(OuterRadius * Math.sin(Angle)).toFixed(1)}`);
      }
      SvgTarget.appendChild(this.CreateSvgElement('polygon', {
        points: Points.join(' '),
        fill: 'var(--board-bg)',
        stroke: 'var(--board-ring)',
        'stroke-width': '10',
        'stroke-linejoin': 'round'
      }));
    }

    DrawCoordinates(SvgTarget, Flipped) {
      const RowLetters = ['I', 'H', 'G', 'F', 'E', 'D', 'C', 'B', 'A'];
      for (let R = -4; R <= 4; R++) {
        const MinQ = Math.max(-4, -4 - R);
        const { X, Y } = this.AxialToPixel(MinQ, R, Flipped);
        const OffsetX = Flipped ? 25 : -25;
        const Label = this.CreateSvgElement('text', {
          x: (X + OffsetX).toFixed(1),
          y: (Y + 3).toFixed(1),
          'text-anchor': 'middle',
          class: 'coord-label'
        });
        Label.textContent = RowLetters[R + 4];
        SvgTarget.appendChild(Label);
      }

      for (let Q = -4; Q <= 0; Q++) {
        const { X, Y } = this.AxialToPixel(Q, 4, Flipped);
        const OffsetY = Flipped ? -24 : 26;
        const Label = this.CreateSvgElement('text', {
          x: X.toFixed(1),
          y: (Y + OffsetY).toFixed(1),
          'text-anchor': 'middle',
          class: 'coord-label'
        });
        Label.textContent = String(Q + 5);
        SvgTarget.appendChild(Label);
      }
    }

    RenderStaticBoard(SvgTarget, Board, Flipped = true, Prefix = 'Prev') {
      if (!SvgTarget || !Board) return;
      SvgTarget.innerHTML = '';
      this.AppendMarbleDefs(SvgTarget, Prefix);
      this.DrawHexagonFrame(SvgTarget);
      if (Prefix === 'Prev') {
        this.DrawCoordinates(SvgTarget, Flipped);
      }

      for (const Cell of Engine.AllCells) {
        const { X, Y } = this.AxialToPixel(Cell.Q, Cell.R, Flipped);
        SvgTarget.appendChild(this.CreateSvgElement('circle', {
          cx: X.toFixed(1), cy: Y.toFixed(1), r: '19.5', fill: 'var(--cell-bg)'
        }));
        const Val = Board[Cell.Key];
        if (Val !== Engine.Empty) {
          SvgTarget.appendChild(this.CreateSvgElement('circle', {
            cx: X.toFixed(1),
            cy: Y.toFixed(1),
            r: '16.5',
            fill: Val === Engine.Black ? `url(#${Prefix}Black)` : `url(#${Prefix}White)`
          }));
        }
      }
    }

    RenderPreview(Layout) {
      this.RenderStaticBoard(this.SvgPreview, Engine.CreateBoard(Layout), true, 'Prev');
    }

    RenderMiniBoard(SvgTarget, Board, Flipped = true) {
      this.RenderStaticBoard(SvgTarget, Board, Flipped, 'Mini');
    }

    RenderActiveBoard() {
      const State = this.Game.GameState;
      if (!State || !this.SvgBoard) return;

      const Snapshot = this.Game.GetDisplayedSnapshot();
      const IsReviewing = this.Game.IsReviewing();
      const Flipped = this.Game.IsBoardFlipped();

      this.SvgBoard.innerHTML = '';
      this.AppendMarbleDefs(this.SvgBoard, 'Game');
      this.DrawHexagonFrame(this.SvgBoard);
      this.DrawCoordinates(this.SvgBoard, Flipped);

      const SelectedKeys = new Set(this.Game.Selected.map((C) => C.Key));
      const LastTo = new Set(Snapshot.LastMove ? Snapshot.LastMove.To : []);

      for (const Cell of Engine.AllCells) {
        const { X, Y } = this.AxialToPixel(Cell.Q, Cell.R, Flipped);
        const Slot = this.CreateSvgElement('circle', {
          cx: X.toFixed(2),
          cy: Y.toFixed(2),
          r: '19.5',
          class: 'hex-cell',
          'data-key': Cell.Key
        });
        Slot.addEventListener('click', () => this.Game.HandleCellClick(Cell.Key));
        this.SvgBoard.appendChild(Slot);
      }

      for (const Cell of Engine.AllCells) {
        const Value = Snapshot.Board[Cell.Key];
        if (Value === Engine.Empty) continue;
        const { X, Y } = this.AxialToPixel(Cell.Q, Cell.R, Flipped);

        if (LastTo.has(Cell.Key)) {
          this.SvgBoard.appendChild(this.CreateSvgElement('circle', {
            cx: X.toFixed(2), cy: Y.toFixed(2), r: '19.2', class: 'marble-last-ring'
          }));
        }

        const Marble = this.CreateSvgElement('circle', {
          cx: X.toFixed(2),
          cy: Y.toFixed(2),
          r: '16.5',
          fill: Value === Engine.Black ? 'url(#GameBlack)' : 'url(#GameWhite)',
          filter: 'url(#GameShadow)',
          class: 'marble-piece',
          'data-key': Cell.Key
        });
        Marble.addEventListener('click', () => this.Game.HandleCellClick(Cell.Key));
        Marble.addEventListener('pointerdown', (Ev) => this.OnMarblePointerDown(Ev, Cell.Key));
        this.SvgBoard.appendChild(Marble);

        if (!IsReviewing && SelectedKeys.has(Cell.Key)) {
          this.SvgBoard.appendChild(this.CreateSvgElement('circle', {
            cx: X.toFixed(2), cy: Y.toFixed(2), r: '19.5', class: 'marble-selected-ring'
          }));
        }
      }

      if (!IsReviewing && this.Game.Selected.length > 0 && this.Game.CanLocalPlayerAct()) {
        const ValidMoves = Engine.GetValidMovesForSelection(State.Board, this.Game.Selected, State.Turn);
        for (const Move of ValidMoves) {
          const [Dx, Dy] = Engine.Directions[Move.DirIndex];
          let Anchor = Move.Cells[0];
          if (Move.Type === 'inline' || Move.Type === 'sumito') {
            const AxisX = Move.Cells.length > 1 ? Move.Cells[1].Q - Move.Cells[0].Q : 0;
            const AxisY = Move.Cells.length > 1 ? Move.Cells[1].R - Move.Cells[0].R : 0;
            Anchor = (Dx === AxisX && Dy === AxisY) ? Move.Cells[Move.Cells.length - 1] : Move.Cells[0];
          } else if (Move.Type === 'broadside') {
            Anchor = Move.Cells[Math.floor(Move.Cells.length / 2)];
          }

          const { X, Y } = this.AxialToPixel(Anchor.Q + Dx, Anchor.R + Dy, Flipped);
          const Group = this.CreateSvgElement('g', { class: 'move-target-group' });
          Group.appendChild(this.CreateSvgElement('circle', {
            cx: X.toFixed(2),
            cy: Y.toFixed(2),
            r: '11',
            class: `move-target-dot ${Move.Type === 'sumito' ? 'push' : ''}`
          }));
          Group.addEventListener('click', (Ev) => {
            Ev.stopPropagation();
            this.Game.ExecuteMove(this.Game.Selected, Move.DirIndex);
          });
          this.SvgBoard.appendChild(Group);
        }
      }
    }

    OnMarblePointerDown(Event, CellKey) {
      if (!this.Game.CanLocalPlayerAct()) return;
      if (this.Game.GameState.Board[CellKey] !== this.Game.GameState.Turn) return;
      this.DragStart = { X: Event.clientX, Y: Event.clientY, Key: CellKey };
    }

    BindSwipeEvents() {
      Root.addEventListener('pointerup', (Event) => {
        if (!this.DragStart) return;
        const DeltaX = Event.clientX - this.DragStart.X;
        const DeltaY = Event.clientY - this.DragStart.Y;
        const Distance = Math.hypot(DeltaX, DeltaY);
        const StartKey = this.DragStart.Key;
        this.DragStart = null;

        if (Distance < 24 || !this.Game.CanLocalPlayerAct()) return;
        if (!this.Game.Selected.some((C) => C.Key === StartKey)) {
          this.Game.Selected = [Engine.ParseKey(StartKey)];
        }

        const Flipped = this.Game.IsBoardFlipped();
        const Angle = Math.atan2(DeltaY, DeltaX);
        let BestDir = 0;
        let BestDot = -Infinity;

        for (let Dir = 0; Dir < 6; Dir++) {
          const [Vx, Vy] = Engine.Directions[Dir];
          const P0 = this.AxialToPixel(0, 0, Flipped);
          const P1 = this.AxialToPixel(Vx, Vy, Flipped);
          const Ux = P1.X - P0.X;
          const Uy = P1.Y - P0.Y;
          const Len = Math.hypot(Ux, Uy);
          const Dot = (Math.cos(Angle) * Ux + Math.sin(Angle) * Uy) / Len;
          if (Dot > BestDot) {
            BestDot = Dot;
            BestDir = Dir;
          }
        }

        const Analysis = Engine.AnalyzeMove(this.Game.GameState.Board, this.Game.Selected, BestDir, this.Game.GameState.Turn);
        if (Analysis.Valid) {
          this.Game.ExecuteMove(this.Game.Selected, BestDir);
        }
      });
    }
  }

  Root.BoardRenderer = BoardRenderer;
})(typeof self !== 'undefined' ? self : this);
