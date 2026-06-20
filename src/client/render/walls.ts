/**
 * Wall rendering — PORTED from the demo's drawWalls(). Cardboard (2-stage, with a crack when
 * chipped) vs taped-steel (the ricochet surface, with cross-hatch + shine). Reads sim grid + cardHp.
 */
import { PALETTE } from '../../shared/palette';
import { Cell, type GameState } from '../../shared/sim/types';
import { cardKey } from '../../shared/sim/world';
import type { Boil } from './doodle';
import { wline, wrect } from './doodle';

export const drawWalls = (ctx: CanvasRenderingContext2D, b: Boil, s: GameState): void => {
  const cell = s.cell;
  for (let y = 0; y < s.rows; y++) {
    for (let x = 0; x < s.cols; x++) {
      const t = s.grid[y]![x]!;
      if (!t) continue;
      const px = x * cell;
      const py = y * cell;

      if (t === Cell.Cardboard) {
        const hp = s.cardHp[cardKey(x, y)] ?? 2;
        ctx.fillStyle = PALETTE.board;
        ctx.globalAlpha = hp >= 2 ? 1 : 0.85;
        ctx.fillRect(px + 2, py + 2, cell - 4, cell - 4);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = PALETTE.boardLine;
        ctx.lineWidth = 2;
        wrect(ctx, b, px + 3, py + 3, cell - 6, cell - 6, 1.5);
        // corrugation line
        ctx.lineWidth = 1;
        ctx.globalAlpha = 0.5;
        wline(ctx, b, px + 6, py + cell / 2, px + cell - 6, py + cell / 2, 1);
        ctx.globalAlpha = 1;
        if (hp < 2) {
          ctx.strokeStyle = PALETTE.ink;
          wline(ctx, b, px + 10, py + 8, px + cell - 12, py + cell - 10, 2.2);
        }
      } else {
        // taped steel
        ctx.fillStyle = PALETTE.tape;
        ctx.fillRect(px + 2, py + 2, cell - 4, cell - 4);
        ctx.strokeStyle = PALETTE.graphite;
        ctx.lineWidth = 1.5;
        wrect(ctx, b, px + 3, py + 3, cell - 6, cell - 6, 1.2);
        // tape cross-hatch + shine
        ctx.globalAlpha = 0.45;
        wline(ctx, b, px + 5, py + 5, px + cell - 5, py + cell - 5, 1.4);
        wline(ctx, b, px + cell - 5, py + 5, px + 5, py + cell - 5, 1.4);
        ctx.globalAlpha = 1;
      }
    }
  }
};
