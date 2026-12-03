(function (Root, Factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = Factory();
  } else {
    Root.AbaloneEngine = Factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const Black = 1;
  const White = 2;
  const Empty = 0;
  const Radius = 4;

  const Directions = [
    [1, 0],
    [1, -1],
    [0, -1],
    [-1, 0],
    [-1, 1],
    [0, 1]
  ];

  const RowLetters = ['I', 'H', 'G', 'F', 'E', 'D', 'C', 'B', 'A'];

  function CreateKey(Q, R) {
    return `${Q},${R}`;
  }

  function ParseKey(KeyText) {
    const [Q, R] = KeyText.split(',').map(Number);
    return { Q, R, Key: KeyText };
  }

  function IsValidCell(Q, R) {
    return Math.abs(Q) <= Radius && Math.abs(R) <= Radius && Math.abs(Q + R) <= Radius;
  }

  const AllCells = [];
  for (let R = -Radius; R <= Radius; R++) {
    for (let Q = -Radius; Q <= Radius; Q++) {
      if (IsValidCell(Q, R)) {
        AllCells.push({ Q, R, Key: CreateKey(Q, R) });
      }
    }
  }

  function GetCellLabel(Q, R) {
    const RowIndex = R + Radius;
    const Letter = RowLetters[RowIndex] || '?';
    const Column = Q + 5;
    return `${Letter}${Column}`;
  }

  function CreateBoard(Layout = 'classic') {
    const Board = {};
    for (const Cell of AllCells) {
      Board[Cell.Key] = Empty;
    }

    if (Layout === 'belgian_daisy') {
      const BlackCells = [
        [0, -4], [1, -4], [-1, -3], [0, -3], [1, -3], [-1, -2], [0, -2],
        [-3, 4], [-4, 4], [-2, 3], [-3, 3], [-4, 3], [-2, 2], [-3, 2]
      ];
      const WhiteCells = [
        [3, -4], [4, -4], [2, -3], [3, -3], [4, -3], [2, -2], [3, -2],
        [0, 4], [-1, 4], [1, 3], [0, 3], [-1, 3], [1, 2], [0, 2]
      ];
      for (const [Q, R] of BlackCells) Board[CreateKey(Q, R)] = Black;
      for (const [Q, R] of WhiteCells) Board[CreateKey(Q, R)] = White;
      return Board;
    }

    if (Layout === 'german_daisy') {
      const BlackCells = [
        [0, -3], [1, -3], [-1, -2], [0, -2], [1, -2], [-1, -1], [0, -1],
        [0, 3], [-1, 3], [1, 2], [0, 2], [-1, 2], [1, 1], [0, 1]
      ];
      const WhiteCells = [
        [3, -3], [4, -3], [2, -2], [3, -2], [4, -2], [2, -1], [3, -1],
        [-3, 3], [-4, 3], [-2, 2], [-3, 2], [-4, 2], [-2, 1], [-3, 1]
      ];
      for (const [Q, R] of BlackCells) Board[CreateKey(Q, R)] = Black;
      for (const [Q, R] of WhiteCells) Board[CreateKey(Q, R)] = White;
      return Board;
    }

    for (const Cell of AllCells) {
      if (Cell.R === -4 || Cell.R === -3) {
        Board[Cell.Key] = Black;
      } else if (Cell.R === -2 && Cell.Q >= 0 && Cell.Q <= 2) {
        Board[Cell.Key] = Black;
      } else if (Cell.R === 4 || Cell.R === 3) {
        Board[Cell.Key] = White;
      } else if (Cell.R === 2 && Cell.Q >= -2 && Cell.Q <= 0) {
        Board[Cell.Key] = White;
      }
    }
    return Board;
  }

  function CloneBoard(Board) {
    return Object.assign({}, Board);
  }

  function CreateGameState(Layout = 'classic') {
    return {
      Board: CreateBoard(Layout),
      Turn: Black,
      Captured: { [Black]: 0, [White]: 0 },
      Winner: null,
      EndReason: null,
      MoveCount: 0,
      Layout,
      LastMove: null,
      History: []
    };
  }

  function ValidateSelection(Board, Cells, Player) {
    if (!Array.isArray(Cells) || Cells.length < 1 || Cells.length > 3) return null;

    const Seen = new Set();
    const Coords = [];
    for (const Item of Cells) {
      const KeyText = typeof Item === 'string' ? Item : CreateKey(Item.Q, Item.R);
      if (Seen.has(KeyText)) return null;
      Seen.add(KeyText);

      const Parsed = typeof Item === 'string' ? ParseKey(Item) : { Q: Item.Q, R: Item.R, Key: KeyText };
      if (!IsValidCell(Parsed.Q, Parsed.R)) return null;
      if (Board[KeyText] !== Player) return null;
      Coords.push(Parsed);
    }

    if (Coords.length === 1) return Coords;

    Coords.sort((A, B) => (A.Q !== B.Q ? A.Q - B.Q : A.R - B.R));
    const DeltaQ = Coords[1].Q - Coords[0].Q;
    const DeltaR = Coords[1].R - Coords[0].R;

    const IsUnitVector = Directions.some(([Vx, Vy]) => Vx === DeltaQ && Vy === DeltaR);
    if (!IsUnitVector) return null;

    if (Coords.length === 3) {
      if (Coords[2].Q - Coords[1].Q !== DeltaQ || Coords[2].R - Coords[1].R !== DeltaR) {
        return null;
      }
    }

    return Coords;
  }

  function ToggleSelection(Board, CurrentSelection, ClickedCell, Player) {
    const KeyText = typeof ClickedCell === 'string' ? ClickedCell : CreateKey(ClickedCell.Q, ClickedCell.R);
    if (Board[KeyText] !== Player) return null;

    const Exists = CurrentSelection.some((Item) => Item.Key === KeyText);
    if (Exists) {
      const Next = CurrentSelection.filter((Item) => Item.Key !== KeyText);
      if (Next.length === 0) return [];
      const Valid = ValidateSelection(Board, Next, Player);
      return Valid || [ParseKey(KeyText)];
    }

    if (CurrentSelection.length >= 3) {
      return [ParseKey(KeyText)];
    }

    const Candidate = [...CurrentSelection, ParseKey(KeyText)];
    const Valid = ValidateSelection(Board, Candidate, Player);
    return Valid || [ParseKey(KeyText)];
  }

  function AnalyzeInlineMove(Board, Ordered, DirIndex, Player, DeltaX, DeltaY) {
    const AxisX = Ordered[1].Q - Ordered[0].Q;
    const AxisY = Ordered[1].R - Ordered[0].R;
    const IsForward = DeltaX === AxisX && DeltaY === AxisY;
    const Lead = IsForward ? Ordered[Ordered.length - 1] : Ordered[0];
    const NextQ = Lead.Q + DeltaX;
    const NextR = Lead.R + DeltaY;

    if (!IsValidCell(NextQ, NextR)) return { Valid: false };

    const NextKey = CreateKey(NextQ, NextR);
    const TargetValue = Board[NextKey];

    if (TargetValue === Empty) {
      return { Valid: true, Type: 'inline', Cells: Ordered, DirIndex, Pushed: [], Ejected: false };
    }
    if (TargetValue === Player) {
      return { Valid: false };
    }

    const Pushed = [{ Q: NextQ, R: NextR, Key: NextKey }];
    let ScanQ = NextQ + DeltaX;
    let ScanR = NextR + DeltaY;

    while (IsValidCell(ScanQ, ScanR)) {
      const ScanKey = CreateKey(ScanQ, ScanR);
      const ScanVal = Board[ScanKey];

      if (ScanVal === Empty) {
        return Pushed.length < Ordered.length
          ? { Valid: true, Type: 'sumito', Cells: Ordered, DirIndex, Pushed, Ejected: false }
          : { Valid: false };
      }
      if (ScanVal === Player) {
        return { Valid: false };
      }

      Pushed.push({ Q: ScanQ, R: ScanR, Key: ScanKey });
      if (Pushed.length >= Ordered.length) {
        return { Valid: false };
      }
      ScanQ += DeltaX;
      ScanR += DeltaY;
    }

    return Pushed.length < Ordered.length
      ? { Valid: true, Type: 'sumito', Cells: Ordered, DirIndex, Pushed, Ejected: true }
      : { Valid: false };
  }

  function AnalyzeMove(Board, Group, DirIndex, Player) {
    const Ordered = ValidateSelection(Board, Group, Player);
    if (!Ordered) return { Valid: false };

    const Vector = Directions[DirIndex];
    if (!Vector) return { Valid: false };
    const [DeltaX, DeltaY] = Vector;

    if (Ordered.length === 1) {
      const NextQ = Ordered[0].Q + DeltaX;
      const NextR = Ordered[0].R + DeltaY;
      if (!IsValidCell(NextQ, NextR)) return { Valid: false };
      if (Board[CreateKey(NextQ, NextR)] !== Empty) return { Valid: false };
      return { Valid: true, Type: 'single', Cells: Ordered, DirIndex, Pushed: [], Ejected: false };
    }

    const AxisX = Ordered[1].Q - Ordered[0].Q;
    const AxisY = Ordered[1].R - Ordered[0].R;
    const IsInline = (DeltaX === AxisX && DeltaY === AxisY) || (DeltaX === -AxisX && DeltaY === -AxisY);

    if (IsInline) {
      return AnalyzeInlineMove(Board, Ordered, DirIndex, Player, DeltaX, DeltaY);
    }

    for (const Cell of Ordered) {
      const NextQ = Cell.Q + DeltaX;
      const NextR = Cell.R + DeltaY;
      if (!IsValidCell(NextQ, NextR)) return { Valid: false };
      if (Board[CreateKey(NextQ, NextR)] !== Empty) return { Valid: false };
    }

    return { Valid: true, Type: 'broadside', Cells: Ordered, DirIndex, Pushed: [], Ejected: false };
  }

  function ApplyMove(State, Cells, DirIndex) {
    if (State.Winner) return null;
    const Player = State.Turn;
    const Analysis = AnalyzeMove(State.Board, Cells, DirIndex, Player);
    if (!Analysis.Valid) return null;

    const NextBoard = CloneBoard(State.Board);
    const [DeltaX, DeltaY] = Directions[DirIndex];
    const Opponent = Player === Black ? White : Black;

    for (const PushedCell of Analysis.Pushed) {
      NextBoard[PushedCell.Key] = Empty;
    }
    for (const PushedCell of Analysis.Pushed) {
      const NextQ = PushedCell.Q + DeltaX;
      const NextR = PushedCell.R + DeltaY;
      if (IsValidCell(NextQ, NextR)) {
        NextBoard[CreateKey(NextQ, NextR)] = Opponent;
      }
    }

    for (const OwnCell of Analysis.Cells) {
      NextBoard[OwnCell.Key] = Empty;
    }
    for (const OwnCell of Analysis.Cells) {
      const NextQ = OwnCell.Q + DeltaX;
      const NextR = OwnCell.R + DeltaY;
      NextBoard[CreateKey(NextQ, NextR)] = Player;
    }

    const NextCaptured = {
      [Black]: State.Captured[Black] + (Player === Black && Analysis.Ejected ? 1 : 0),
      [White]: State.Captured[White] + (Player === White && Analysis.Ejected ? 1 : 0)
    };

    const Winner = NextCaptured[Player] >= 6 ? Player : null;
    const First = Analysis.Cells[0];
    const DestLabel = GetCellLabel(First.Q + DeltaX, First.R + DeltaY);
    const SourceLabel = Analysis.Cells.map((C) => GetCellLabel(C.Q, C.R)).join('+');
    const Notation = `${SourceLabel} → ${DestLabel}${Analysis.Ejected ? ' ★' : ''}`;

    return {
      Board: NextBoard,
      Turn: Opponent,
      Captured: NextCaptured,
      Winner,
      EndReason: Winner ? 'eject' : null,
      MoveCount: State.MoveCount + 1,
      Layout: State.Layout,
      LastMove: {
        Player,
        From: Analysis.Cells.map((C) => C.Key),
        To: Analysis.Cells.map((C) => CreateKey(C.Q + DeltaX, C.R + DeltaY)),
        Pushed: Analysis.Pushed.map((P) => P.Key),
        Ejected: Analysis.Ejected,
        DirIndex,
        Notation
      },
      History: [...State.History, Notation]
    };
  }

  function GetValidMovesForSelection(Board, Cells, Player) {
    const Moves = [];
    for (let Dir = 0; Dir < 6; Dir++) {
      const Result = AnalyzeMove(Board, Cells, Dir, Player);
      if (Result.Valid) Moves.push(Result);
    }
    return Moves;
  }

  function GetAllValidMoves(Board, Player) {
    const PlayerCells = AllCells.filter((Cell) => Board[Cell.Key] === Player);
    const Groups = [];

    for (const Cell of PlayerCells) {
      Groups.push([Cell]);
      for (let Dir = 0; Dir < 3; Dir++) {
        const [Dx, Dy] = Directions[Dir];
        const Q2 = Cell.Q + Dx;
        const R2 = Cell.R + Dy;
        const Key2 = CreateKey(Q2, R2);
        if (IsValidCell(Q2, R2) && Board[Key2] === Player) {
          const Cell2 = { Q: Q2, R: R2, Key: Key2 };
          Groups.push([Cell, Cell2]);

          const Q3 = Q2 + Dx;
          const R3 = R2 + Dy;
          const Key3 = CreateKey(Q3, R3);
          if (IsValidCell(Q3, R3) && Board[Key3] === Player) {
            Groups.push([Cell, Cell2, { Q: Q3, R: R3, Key: Key3 }]);
          }
        }
      }
    }

    const Moves = [];
    for (const Group of Groups) {
      for (let Dir = 0; Dir < 6; Dir++) {
        const Result = AnalyzeMove(Board, Group, Dir, Player);
        if (Result.Valid) Moves.push(Result);
      }
    }
    return Moves;
  }

  return {
    Black,
    White,
    Empty,
    Directions,
    Radius,
    AllCells,
    CreateKey,
    ParseKey,
    IsValidCell,
    GetCellLabel,
    CreateBoard,
    CreateGameState,
    ValidateSelection,
    ToggleSelection,
    AnalyzeMove,
    ApplyMove,
    GetValidMovesForSelection,
    GetAllValidMoves
  };
}));
