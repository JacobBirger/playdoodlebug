/**
 * Wall rendering — PORTED from the demo's drawWalls(). Cardboard (2-stage, with a crack when
 * chipped) vs taped-steel (the ricochet surface, with cross-hatch + shine). Reads sim grid + cardHp.
 */
import { PALETTE } from '../../shared/palette';
import { Cell, type GameState } from '../../shared/sim/types';
import { CARD_HP } from '../../shared/sim/constants';
import { cardKey } from '../../shared/sim/world';
import type { Boil } from './doodle';
import { wcircle, wline, wrect } from './doodle';

export const drawWalls = (ctx: CanvasRenderingContext2D, b: Boil, s: GameState): void => {
  const cell = s.cell;
  for (let y = 0; y < s.rows; y++) {
    for (let x = 0; x < s.cols; x++) {
      const t = s.grid[y]![x]!;
      if (!t) continue;
      const px = x * cell;
      const py = y * cell;

      if (t === Cell.Glue) {
        // a translucent amber spill
        ctx.fillStyle = 'rgba(210,170,70,0.40)';
        ctx.beginPath();
        ctx.ellipse(px + cell / 2, py + cell / 2, cell * 0.42, cell * 0.34, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = PALETTE.boardLine;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 1.4;
        wcircle(ctx, b, px + cell / 2, py + cell / 2, cell * 0.36, 1.4);
        ctx.globalAlpha = 1;
        continue;
      }
      if (t === Cell.Smudge) {
        // pencil-smudge concealment patch
        ctx.fillStyle = 'rgba(90,90,90,0.30)';
        ctx.beginPath();
        ctx.ellipse(px + cell / 2, py + cell / 2, cell * 0.46, cell * 0.4, 0, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      if (t === Cell.Staples) {
        // a cluster of little crossed pins
        ctx.strokeStyle = PALETTE.graphite;
        ctx.lineWidth = 2;
        for (let i = 0; i < 3; i++) {
          const sx = px + 10 + i * 9;
          const sy = py + 14 + ((i % 2) * 12);
          wline(ctx, b, sx, sy, sx + 7, sy, 1);
          wline(ctx, b, sx + 3, sy - 3, sx + 3, sy + 3, 1);
        }
        continue;
      }
      if (t === Cell.Tear) {
        // a torn hole — handled as the exit visual in scene.ts; draw a faint rip here too
        ctx.strokeStyle = PALETTE.ink;
        ctx.globalAlpha = 0.5;
        ctx.lineWidth = 2;
        wline(ctx, b, px + 6, py + 8, px + cell - 8, py + cell - 6, 3);
        ctx.globalAlpha = 1;
        continue;
      }
      if (t === Cell.Fire) {
        const flick = (s.fire[`${x},${y}`] ?? 0) % 6;
        ctx.fillStyle = PALETTE.scorch;
        ctx.globalAlpha = 0.85;
        ctx.fillRect(px + 4, py + 4, cell - 8, cell - 8);
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#7a2f12';
        ctx.lineWidth = 2;
        wline(ctx, b, px + 10, py + cell - 8 - flick, px + cell / 2, py + 8, 3);
        wline(ctx, b, px + cell - 10, py + cell - 8, px + cell / 2 + flick, py + 10, 3);
        continue;
      }

      if (t === Cell.Cardboard) {
        const hp = s.cardHp[cardKey(x, y)] ?? CARD_HP;
        const damage = CARD_HP - hp; // 0 = pristine, grows with each hit
        ctx.fillStyle = PALETTE.board;
        // darker/dingier the more it's been hit
        ctx.globalAlpha = 1 - damage * 0.12;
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
        // a crack scribble per hit taken, so one hit already reads as "damaged"
        if (damage > 0) {
          ctx.strokeStyle = PALETTE.ink;
          ctx.lineWidth = 2.2;
          wline(ctx, b, px + 10, py + 8, px + cell - 12, py + cell - 10, 2.2);
          if (damage > 1) {
            // second hit: a crossing crack + a chipped corner so it reads as nearly broken
            wline(ctx, b, px + cell - 10, py + 9, px + 11, py + cell - 9, 2.2);
            ctx.lineWidth = 1.6;
            wline(ctx, b, px + cell - 12, py + 5, px + cell - 5, py + 12, 1.6);
          }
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
