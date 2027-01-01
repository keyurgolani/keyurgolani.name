import { Box, Headline, mix, type StudioThumbnail } from '@portfolio/kit/studio-thumbnail';

// Studio's thumbnail of Lens (`./studio-thumbnail`), which its picker and Compare's grid
// draw before a live frame: pure, the palette in and the SVG out, 136 by 85 (16:10). The
// home page at 1440 by 900: the tagline, the docked question with one of its three reasons
// chosen, and one grid of records whose lit ones stand out where they are, the rest quieter.
/** The cells the path lights: spread through the grid, since a lit record keeps its place. */
const LIT: ReadonlySet<number> = new Set([0, 2, 5, 7, 10]);

const thumbnail: StudioThumbnail = (p) => {
  const lit = mix(p.surface, p.accent, 0.22);
  const quiet = mix(p.canvas, p.surface, 0.5);
  // The grid: four columns, three rows; five cells through it are the lit path, each in its place.
  const cells = Array.from({ length: 12 }, (_, index) => ({
    x: 8 + (index % 4) * 30.5,
    y: 47 + Math.floor(index / 4) * 12,
    lit: LIT.has(index),
  }));
  return (
    <>
      <Box x={0} y={0} w={136} h={85} fill={p.canvas} />
      <Box x={8} y={5} w={18} h={1.6} fill={p.muted} rx={0.8} />
      <Headline x={8} y={20} size={11} fill={p.text} w={78} />
      {/* The docked question: a bar with its three reasons, the middle one chosen. */}
      <Box x={8} y={28} w={120} h={13} fill={p.surface} rx={2} />
      <Box x={12} y={32.5} w={22} h={2.4} fill={p.strong} rx={1} />
      <Box x={42} y={30.5} w={82} h={8} fill={p.canvas} rx={1.5} />
      <Box x={43} y={31.5} w={26} h={6} fill={p.canvas} rx={1} />
      <Box x={70} y={31.5} w={26} h={6} fill={p.accent} rx={1} />
      <Box x={97} y={31.5} w={26} h={6} fill={p.canvas} rx={1} />
      {cells.map(({ x, y, lit: on }, index) => (
        <g key={index}>
          {on ? <Box x={x - 0.6} y={y - 0.6} w={29.2} h={11.2} fill={p.accent} rx={1.8} /> : null}
          <Box x={x} y={y} w={28} h={10} fill={on ? lit : quiet} rx={1.5} />
          <Box
            x={x + 2.5}
            y={y + 2.5}
            w={on ? 16 : 13}
            h={1.6}
            fill={on ? p.text : p.muted}
            rx={0.8}
          />
          {on ? <Box x={x + 2.5} y={y + 6.5} w={10} h={1.2} fill={p.accent} rx={0.6} /> : null}
        </g>
      ))}
    </>
  );
};

export default thumbnail;
