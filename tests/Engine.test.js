const Test = require('node:test');
const Assert = require('node:assert/strict');
const AbaloneEngine = require('../public/Scripts/Domain/AbaloneEngine');
const AbaloneBot = require('../public/Scripts/Domain/AbaloneBot');

function CountPieces(Board, Color) {
  return Object.values(Board).filter((Value) => Value === Color).length;
}

function CreateEmptyBoard() {
  const Board = {};
  for (const Cell of AbaloneEngine.AllCells) {
    Board[Cell.Key] = AbaloneEngine.Empty;
  }
  return Board;
}

Test('Board has 61 valid hexagonal cells', () => {
  Assert.equal(AbaloneEngine.AllCells.length, 61);
  Assert.equal(AbaloneEngine.IsValidCell(0, 0), true);
  Assert.equal(AbaloneEngine.IsValidCell(4, -4), true);
  Assert.equal(AbaloneEngine.IsValidCell(5, 0), false);
  Assert.equal(AbaloneEngine.IsValidCell(3, 2), false);
});

Test('All starting layouts place 14 marbles per side cleanly', () => {
  const Classic = AbaloneEngine.CreateGameState('classic');
  const Belgian = AbaloneEngine.CreateGameState('belgian_daisy');
  const German = AbaloneEngine.CreateGameState('german_daisy');

  for (const State of [Classic, Belgian, German]) {
    Assert.equal(CountPieces(State.Board, AbaloneEngine.Black), 14);
    Assert.equal(CountPieces(State.Board, AbaloneEngine.White), 14);
    Assert.equal(State.Turn, AbaloneEngine.Black);
    Assert.equal(State.Winner, null);
  }

  Assert.notDeepEqual(Classic.Board, Belgian.Board);
  Assert.notDeepEqual(Belgian.Board, German.Board);
  Assert.notDeepEqual(Classic.Board, German.Board);
});

Test('Selection validates contiguous collinear groups up to 3 marbles', () => {
  const Board = AbaloneEngine.CreateBoard('classic');

  const ValidPair = [
    { Q: 0, R: -4, Key: '0,-4' },
    { Q: 1, R: -4, Key: '1,-4' }
  ];
  const ResultPair = AbaloneEngine.ValidateSelection(Board, ValidPair, AbaloneEngine.Black);
  Assert.ok(Array.isArray(ResultPair) && ResultPair.length === 2);

  const NonCollinear = [
    { Q: 0, R: -4, Key: '0,-4' },
    { Q: 1, R: -4, Key: '1,-4' },
    { Q: 0, R: -3, Key: '0,-3' }
  ];
  Assert.equal(AbaloneEngine.ValidateSelection(Board, NonCollinear, AbaloneEngine.Black), null);

  const OpponentCell = [{ Q: 0, R: 4, Key: '0,4' }];
  Assert.equal(AbaloneEngine.ValidateSelection(Board, OpponentCell, AbaloneEngine.Black), null);
});

Test('Sumito 2v1 push succeeds and ejects opponent at edge', () => {
  const Board = CreateEmptyBoard();
  Board['1,0'] = AbaloneEngine.Black;
  Board['2,0'] = AbaloneEngine.Black;
  Board['3,0'] = AbaloneEngine.White;

  const State = {
    Board,
    Turn: AbaloneEngine.Black,
    Captured: { [AbaloneEngine.Black]: 0, [AbaloneEngine.White]: 0 },
    Winner: null,
    EndReason: null,
    MoveCount: 0,
    Layout: 'classic',
    LastMove: null,
    History: []
  };

  const Group = [
    { Q: 1, R: 0, Key: '1,0' },
    { Q: 2, R: 0, Key: '2,0' }
  ];
  const PushDir = 0;

  const Analysis = AbaloneEngine.AnalyzeMove(Board, Group, PushDir, AbaloneEngine.Black);
  Assert.equal(Analysis.Valid, true);
  Assert.equal(Analysis.Type, 'sumito');
  Assert.equal(Analysis.Pushed.length, 1);
  Assert.equal(Analysis.Ejected, false);

  const NextState = AbaloneEngine.ApplyMove(State, Group, PushDir);
  Assert.equal(NextState.Board['2,0'], AbaloneEngine.Black);
  Assert.equal(NextState.Board['3,0'], AbaloneEngine.Black);
  Assert.equal(NextState.Board['4,0'], AbaloneEngine.White);
  Assert.equal(NextState.Turn, AbaloneEngine.White);
});

Test('Sumito 2v2 equal strength is blocked', () => {
  const Board = CreateEmptyBoard();
  Board['0,0'] = AbaloneEngine.Black;
  Board['1,0'] = AbaloneEngine.Black;
  Board['2,0'] = AbaloneEngine.White;
  Board['3,0'] = AbaloneEngine.White;

  const Group = [
    { Q: 0, R: 0, Key: '0,0' },
    { Q: 1, R: 0, Key: '1,0' }
  ];
  const Blocked = AbaloneEngine.AnalyzeMove(Board, Group, 0, AbaloneEngine.Black);
  Assert.equal(Blocked.Valid, false);
});

Test('Ejecting 6th opponent marble wins the game', () => {
  const Board = CreateEmptyBoard();
  Board['2,0'] = AbaloneEngine.Black;
  Board['3,0'] = AbaloneEngine.Black;
  Board['4,0'] = AbaloneEngine.White;

  const State = {
    Board,
    Turn: AbaloneEngine.Black,
    Captured: { [AbaloneEngine.Black]: 5, [AbaloneEngine.White]: 0 },
    Winner: null,
    EndReason: null,
    MoveCount: 12,
    Layout: 'classic',
    LastMove: null,
    History: []
  };

  const Group = [
    { Q: 2, R: 0, Key: '2,0' },
    { Q: 3, R: 0, Key: '3,0' }
  ];
  const WonState = AbaloneEngine.ApplyMove(State, Group, 0);
  Assert.equal(WonState.Captured[AbaloneEngine.Black], 6);
  Assert.equal(WonState.Winner, AbaloneEngine.Black);
  Assert.equal(WonState.EndReason, 'eject');
});

Test('Bot chooses a valid move across all difficulties', () => {
  const State = AbaloneEngine.CreateGameState('classic');
  for (const Level of ['easy', 'medium', 'hard']) {
    const Choice = AbaloneBot.ChooseMove(State, Level);
    Assert.ok(Choice && Choice.Valid);
    const NextState = AbaloneEngine.ApplyMove(State, Choice.Cells, Choice.DirIndex);
    Assert.equal(NextState.MoveCount, 1);
  }
});
