//# sourceMappingURL=examples.mjs.map
import { List$Empty$const as $List$Empty$const, prepend as listPrepend } from "./gleam.mjs";

export const all = /* @__PURE__ */ listPrepend(
  [
    "crossfire",
    "// Four fans of lines sweep out of the corners at once, two clockwise and two\n// counterclockwise, until the middle is a mesh with only small gaps left.\nfn draw(shape_slider: Int) -> List(Path) {\n  let n = 16 + shape_slider / 5\n  list.flatten([\n    fan(-500, -500, 1, 1, 0, n, 0, 10),\n    fan(500, 500, -1, -1, 0, n, 0, 14),\n    fan(500, -500, -1, 1, 0, n, 1, 18),\n    fan(-500, 500, 1, -1, 0, n, 1, 22),\n  ])\n}\n\n// Lines from the corner (cx, cy) to points that run along the two far edges.\n// rev is 1 to sweep the other way.\nfn fan(cx: Int, cy: Int, sx: Int, sy: Int, i: Int, n: Int, rev: Int, t0: Int) -> List(Path) {\n  case i > n {\n    True -> []\n    False -> {\n      let k = case rev == 1 {\n        True -> n - i\n        False -> i\n      }\n      let far = case k * 2 <= n {\n        True -> Point(cx + sx * 1000, cy + sy * 2000 * k / n)\n        False -> Point(cx + sx * 2000 * { n - k } / n, cy + sy * 1000)\n      }\n      let t = t0 + i * 12\n      [Path(Line(Point(cx, cy), far), t, t + 5, 4), ..fan(cx, cy, sx, sy, i + 1, n, rev, t0)]\n    }\n  }\n}\n",
  ],
  listPrepend(
    [
      "closing_spiral",
      "// A square spiral winds in from the edge of the canvas. Its tip moves almost as\n// fast as the dot, and the corridor it leaves behind is barely wider than the dot.\nfn draw(shape_slider: Int) -> List(Path) {\n  let gap = 70 - shape_slider / 5\n  let speed = 32 + shape_slider / 2\n  spiral(Point(-480, -480), Point(1, 0), 960, 0, gap, speed, 0)\n}\n\n// Each side runs len in direction d, then turns. Every second side is a gap\n// shorter than the last, so the walls wind inward.\nfn spiral(p: Point, d: Point, len: Int, side: Int, gap: Int, speed: Int, t: Int) -> List(Path) {\n  case len < gap {\n    True -> []\n    False -> {\n      let q = Point(p.x + d.x * len, p.y + d.y * len)\n      let dur = len / speed\n      let next = case side % 2 == 0 {\n        True -> len\n        False -> len - gap\n      }\n      [Path(Line(p, q), t, t + dur, 5), ..spiral(q, Point(0 - d.y, d.x), next, side + 1, gap, speed, t + dur)]\n    }\n  }\n}\n",
    ],
    listPrepend(
      [
        "lasers",
        "// A laser beam fires every 0.7 seconds at a random place, in a random one of four\n// directions, crossing 600 units in 0.6 seconds. Nothing repeats between runs.\nfn draw(shape_slider: Int) -> List(Path) {\n  lasers(0, 40 + shape_slider / 2, 10)\n}\n\nfn lasers(i: Int, n: Int, t: Int) -> List(Path) {\n  case i == n {\n    True -> []\n    False -> {\n      let c = random(-460, 461)\n      let s = random(-500, 1)\n      let beam = case random(0, 4) {\n        0 -> Line(Point(s, c), Point(s + 600, c))\n        1 -> Line(Point(s + 600, c), Point(s, c))\n        2 -> Line(Point(c, s), Point(c, s + 600))\n        _ -> Line(Point(c, s + 600), Point(c, s))\n      }\n      [Path(beam, t, t + 6, 6), ..lasers(i + 1, n, t + 7)]\n    }\n  }\n}\n",
      ],
      listPrepend(
        [
          "forest",
          "// Eight trees grow in toward the middle, one every three seconds (faster with the\n// shape slider): first from the middle of each edge, then from the corners.\n// Their branches cross in the centre.\nfn draw(shape_slider: Int) -> List(Path) {\n  let depth = 6 + shape_slider / 100\n  let gap = 30 - shape_slider / 5\n  list.flatten([\n    branch(Point(0, 500), Point(0, -200), 0, depth, 0),\n    branch(Point(0, -500), Point(0, 200), 0, depth, gap * 1),\n    branch(Point(-500, 0), Point(200, 0), 0, depth, gap * 2),\n    branch(Point(500, 0), Point(-200, 0), 0, depth, gap * 3),\n    branch(Point(-500, -500), Point(140, 140), 0, depth, gap * 4),\n    branch(Point(500, 500), Point(-140, -140), 0, depth, gap * 5),\n    branch(Point(500, -500), Point(-140, 140), 0, depth, gap * 6),\n    branch(Point(-500, 500), Point(140, -140), 0, depth, gap * 7),\n  ])\n}\n\n// A branch from p along d, then two shorter branches turned 45 degrees each way.\nfn branch(p: Point, d: Point, level: Int, depth: Int, t: Int) -> List(Path) {\n  case level == depth {\n    True -> []\n    False -> {\n      let q = Point(p.x + d.x, p.y + d.y)\n      let left = Point({ d.x - d.y } / 2, { d.y + d.x } / 2)\n      let right = Point({ d.x + d.y } / 2, { d.y - d.x } / 2)\n      let start = t + level * 6\n      [\n        Path(Line(p, q), start, start + 6, depth - level + 2),\n        ..list.append(\n          branch(q, left, level + 1, depth, t),\n          branch(q, right, level + 1, depth, t),\n        )\n      ]\n    }\n  }\n}\n",
        ],
        listPrepend(
          [
            "halo",
            "// String art in every quadrant, curving in from the axes and out from the\n// corners at the same time. The axes become walls, and each quadrant closes\n// down to a thin curved lane.\nfn draw(shape_slider: Int) -> List(Path) {\n  let n = 16 + shape_slider / 5\n  list.flatten([\n    strings(0, 1, 1, n, 0),\n    strings(0, -1, 1, n, 3),\n    strings(0, -1, -1, n, 6),\n    strings(0, 1, -1, n, 9),\n    corner(0, 1, 1, n, 6),\n    corner(0, -1, 1, n, 9),\n    corner(0, -1, -1, n, 0),\n    corner(0, 1, -1, n, 3),\n  ])\n}\n\n// Strings from one axis to the other, curving around the origin.\nfn strings(i: Int, sx: Int, sy: Int, n: Int, t0: Int) -> List(Path) {\n  case i > n {\n    True -> []\n    False -> {\n      let a = Point(sx * 480 * i / n, 0)\n      let b = Point(0, sy * 480 * { n - i } / n)\n      let t = t0 + i * 12\n      [Path(Line(a, b), t, t + 5, 3), ..strings(i + 1, sx, sy, n, t0)]\n    }\n  }\n}\n\n// Strings between the two edges that meet at a corner, curving around it.\nfn corner(i: Int, sx: Int, sy: Int, n: Int, t0: Int) -> List(Path) {\n  case i > n {\n    True -> []\n    False -> {\n      let a = Point(sx * 490, sy * 490 * i / n)\n      let b = Point(sx * 490 * { n - i } / n, sy * 490)\n      let t = t0 + i * 12\n      [Path(Line(a, b), t, t + 5, 3), ..corner(i + 1, sx, sy, n, t0)]\n    }\n  }\n}\n",
          ],
          $List$Empty$const,
        ),
      ),
    ),
  ),
);
