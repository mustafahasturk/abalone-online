(function (Root, Factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = Factory(require('./AbaloneEngine.js'));
  } else {
    Root.AbaloneBot = Factory(Root.AbaloneEngine);
  }
}(typeof self !== 'undefined' ? self : this, function (Engine) {
  'use strict';

  const DistanceCache = {};
  for (const Cell of Engine.AllCells) {
    DistanceCache[Cell.Key] = Math.max(Math.abs(Cell.Q), Math.abs(Cell.R), Math.abs(Cell.Q + Cell.R));
  }

  function EvaluateState(State, AiPlayer) {
    if (State.Winner === AiPlayer) return 100000;
    const Opponent = AiPlayer === Engine.Black ? Engine.White : Engine.Black;
    if (State.Winner === Opponent) return -100000;

    let Score = (State.Captured[AiPlayer] - State.Captured[Opponent]) * 1200;
    let AiCenter = 0;
    let OppCenter = 0;
    let AiCohesion = 0;
    let OppCohesion = 0;
    let AiEdgePenalty = 0;
    let OppEdgePenalty = 0;

    for (const Cell of Engine.AllCells) {
      const Value = State.Board[Cell.Key];
      if (Value === Engine.Empty) continue;

      const Distance = DistanceCache[Cell.Key];
      const CenterBonus = (4 - Distance) * 14;
      const EdgeDanger = Distance === 4 ? 22 : (Distance === 3 ? 6 : 0);

      let Neighbors = 0;
      for (let Dir = 0; Dir < 6; Dir++) {
        const NextQ = Cell.Q + Engine.Directions[Dir][0];
        const NextR = Cell.R + Engine.Directions[Dir][1];
        if (Engine.IsValidCell(NextQ, NextR) && State.Board[Engine.CreateKey(NextQ, NextR)] === Value) {
          Neighbors++;
        }
      }

      if (Value === AiPlayer) {
        AiCenter += CenterBonus;
        AiCohesion += Neighbors * 5;
        AiEdgePenalty += EdgeDanger;
      } else {
        OppCenter += CenterBonus;
        OppCohesion += Neighbors * 5;
        OppEdgePenalty += EdgeDanger;
      }
    }

    Score += (AiCenter - OppCenter);
    Score += (AiCohesion - OppCohesion);
    Score -= (AiEdgePenalty - OppEdgePenalty);
    return Score;
  }

  function ScoreMovePriority(Move) {
    let Priority = 0;
    if (Move.Ejected) Priority += 500;
    if (Move.Type === 'sumito') Priority += 120 + Move.Pushed.length * 30;
    if (Move.Cells.length === 3) Priority += 20;
    if (Move.Cells.length === 2) Priority += 10;
    return Priority;
  }

  function ChooseMove(State, Difficulty = 'medium') {
    const AiPlayer = State.Turn;
    const Moves = Engine.GetAllValidMoves(State.Board, AiPlayer);
    if (Moves.length === 0) return null;

    if (Difficulty === 'easy') {
      const EjectMoves = Moves.filter((M) => M.Ejected);
      if (EjectMoves.length > 0 && Math.random() < 0.6) {
        return EjectMoves[Math.floor(Math.random() * EjectMoves.length)];
      }
      return Moves[Math.floor(Math.random() * Moves.length)];
    }

    Moves.sort((A, B) => ScoreMovePriority(B) - ScoreMovePriority(A));

    if (Difficulty === 'medium') {
      let BestScore = -Infinity;
      let BestMoves = [];
      for (const Move of Moves) {
        const NextState = Engine.ApplyMove(State, Move.Cells, Move.DirIndex);
        const Value = EvaluateState(NextState, AiPlayer) + (Math.random() * 8 - 4);
        if (Value > BestScore) {
          BestScore = Value;
          BestMoves = [Move];
        } else if (Math.abs(Value - BestScore) < 0.5) {
          BestMoves.push(Move);
        }
      }
      return BestMoves[Math.floor(Math.random() * BestMoves.length)];
    }

    const CandidateLimit = Math.min(Moves.length, 45);
    let BestScore = -Infinity;
    let BestMove = Moves[0];
    let Alpha = -Infinity;

    for (let Index = 0; Index < CandidateLimit; Index++) {
      const Move = Moves[Index];
      const NextState = Engine.ApplyMove(State, Move.Cells, Move.DirIndex);
      if (NextState.Winner === AiPlayer) return Move;

      const OppMoves = Engine.GetAllValidMoves(NextState.Board, NextState.Turn);
      OppMoves.sort((A, B) => ScoreMovePriority(B) - ScoreMovePriority(A));
      const OppLimit = Math.min(OppMoves.length, 30);

      let MinValue = Infinity;
      if (OppLimit === 0) {
        MinValue = EvaluateState(NextState, AiPlayer);
      } else {
        for (let OppIdx = 0; OppIdx < OppLimit; OppIdx++) {
          const OppMove = OppMoves[OppIdx];
          const OppState = Engine.ApplyMove(NextState, OppMove.Cells, OppMove.DirIndex);
          const Value = EvaluateState(OppState, AiPlayer);
          if (Value < MinValue) MinValue = Value;
          if (MinValue <= Alpha) break;
        }
      }

      if (MinValue > BestScore) {
        BestScore = MinValue;
        BestMove = Move;
      }
      if (BestScore > Alpha) {
        Alpha = BestScore;
      }
    }

    return BestMove;
  }

  return {
    ChooseMove,
    EvaluateState
  };
}));
