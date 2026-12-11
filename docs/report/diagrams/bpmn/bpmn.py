"""Мінімальний генератор BPMN-діаграм у SVG (пули, доріжки, події, задачі, шлюзи, потоки).

Використання: python3 bpmn.py <out-dir>  -- пише bpmn-*.svg для кожної діаграми з diagrams.py.
"""
import html
import sys
from pathlib import Path

FONT = "Times New Roman"
FS = 15          # розмір шрифту, px
SP = 128         # крок колонок
X0 = 96          # лівий край першої колонки (після заголовків пулу й доріжки)
LANE_H = 128     # висота доріжки з одним рядом
ROW_H = 104      # висота кожного додаткового ряду
TW, TH = 112, 70  # задача
R = 19           # радіус події
G = 27           # півдіагональ шлюзу


class Diagram:
    def __init__(self, pool, lanes, cols):
        """lanes: [(назва, кількість рядів)]."""
        self.pool, self.lanes, self.cols = pool, lanes, cols
        self.nodes, self.edges, self.lane_top = {}, [], {}
        y = 10
        for name, rows in lanes:
            self.lane_top[name] = (y, rows)
            y += LANE_H + (rows - 1) * ROW_H
        self.height = y + 10
        self.width = X0 + cols * SP + 10

    def cx(self, c):
        return X0 + SP / 2 + c * SP

    def cy(self, lane, row=0):
        return self.lane_top[lane][0] + LANE_H / 2 + row * ROW_H

    def lane_edge(self, lane, top=True):
        y, rows = self.lane_top[lane]
        return y if top else y + LANE_H + (rows - 1) * ROW_H

    def add(self, key, kind, lane, col, text="", row=0, label="b"):
        self.nodes[key] = dict(kind=kind, x=self.cx(col), y=self.cy(lane, row), text=text, label=label)

    def port(self, key, side):
        n = self.nodes[key]
        hw, hh = {"task": (TW / 2, TH / 2), "gw": (G, G)}.get(n["kind"], (R, R))
        dx, dy = {"l": (-hw, 0), "r": (hw, 0), "t": (0, -hh), "b": (0, hh)}[side]
        return n["x"] + dx, n["y"] + dy

    def flow(self, a, b, sa="r", sb="l", via=(), text="", tpos=None, msg=False):
        """via: проміжні точки; ('x', v) / ('y', v) -- лише одна координата (інша з попередньої точки)."""
        p = [self.port(a, sa)]
        for v in via:
            if v[0] == "x":
                p.append((v[1], p[-1][1]))
            elif v[0] == "y":
                p.append((p[-1][0], v[1]))
            else:
                p.append(v)
        end = self.port(b, sb)
        last = p[-1]
        if last[0] != end[0] and last[1] != end[1]:
            # Довести ламану до порту прямими кутами: спершу вздовж напрямку входу.
            p.append((last[0], end[1]) if sb in "lr" else (end[0], last[1]))
        p.append(end)
        self.edges.append(dict(points=p, text=text, tpos=tpos, msg=msg))

    # ---------- SVG ----------
    def text(self, x, y, s, anchor="middle", size=FS, weight="normal", rotate=None):
        lines = s.split("\n")
        y0 = y - (len(lines) - 1) * size * 0.58
        tr = f' transform="rotate({rotate} {x} {y})"' if rotate is not None else ""
        out = [f'<text x="{x}" y="{y0}" text-anchor="{anchor}" font-size="{size}" '
               f'font-weight="{weight}" dominant-baseline="central"{tr}>']
        for i, ln in enumerate(lines):
            out.append(f'<tspan x="{x}" dy="{0 if i == 0 else size * 1.16}">{html.escape(ln)}</tspan>')
        out.append("</text>")
        return "".join(out)

    def svg(self):
        W, H = self.width, self.height
        o = [f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" '
             f'font-family="{FONT}" fill="none" stroke="#000" stroke-width="1.6">',
             '<defs><marker id="a" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="9" markerHeight="9" '
             'orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="#000" stroke="none"/></marker>'
             '<marker id="m" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="10" markerHeight="10" '
             'orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#fff" stroke="#000"/></marker></defs>',
             f'<rect x="0" y="0" width="{W}" height="{H}" fill="#fff" stroke="none"/>']
        top, bot = 10, H - 10
        o.append(f'<rect x="6" y="{top}" width="{W - 12}" height="{bot - top}"/>')
        o.append(f'<line x1="36" y1="{top}" x2="36" y2="{bot}"/>')
        o.append(f'<g fill="#000" stroke="none">{self.text(21, (top + bot) / 2, self.pool, weight="bold", rotate=-90)}</g>')
        for i, (name, rows) in enumerate(self.lanes):
            y = self.lane_top[name][0]
            h = LANE_H + (rows - 1) * ROW_H
            if i:
                o.append(f'<line x1="36" y1="{y}" x2="{W - 6}" y2="{y}"/>')
            o.append(f'<line x1="{X0 - 12}" y1="{y}" x2="{X0 - 12}" y2="{y + h}"/>')
            o.append(f'<g fill="#000" stroke="none">{self.text(60, y + h / 2, name, size=FS - 1, rotate=-90)}</g>')
        for e in self.edges:
            pts = " ".join(f"{x},{y}" for x, y in e["points"])
            if e["msg"]:
                o.append(f'<polyline points="{pts}" stroke-dasharray="7 5" marker-end="url(#m)"/>')
                x, y = e["points"][0]
                o.append(f'<circle cx="{x}" cy="{y}" r="4" fill="#fff"/>')
            else:
                o.append(f'<polyline points="{pts}" marker-end="url(#a)"/>')
            if e["text"]:
                (x1, y1), (x2, y2) = e["points"][0], e["points"][1]
                tx, ty = e["tpos"] or (x1 + 5, y1 - 12)
                o.append(f'<g fill="#000" stroke="none">{self.text(tx, ty, e["text"], anchor="start", size=FS - 1)}</g>')
        for n in self.nodes.values():
            x, y, k = n["x"], n["y"], n["kind"]
            if k == "task":
                o.append(f'<rect x="{x - TW / 2}" y="{y - TH / 2}" width="{TW}" height="{TH}" rx="9" fill="#fff"/>')
                o.append(f'<g fill="#000" stroke="none">{self.text(x, y, n["text"], size=FS - 1)}</g>')
                continue
            if k == "gw":
                o.append(f'<path d="M{x},{y - G} L{x + G},{y} L{x},{y + G} L{x - G},{y} z" fill="#fff"/>')
                o.append(f'<path d="M{x - 9},{y - 9} L{x + 9},{y + 9} M{x + 9},{y - 9} L{x - 9},{y + 9}" stroke-width="3"/>')
                half = G
            else:
                sw = {"start": 1.6, "end": 4.5, "msg": 1.6}[k]
                o.append(f'<circle cx="{x}" cy="{y}" r="{R}" fill="#fff" stroke-width="{sw}"/>')
                if k == "msg":
                    o.append(f'<circle cx="{x}" cy="{y}" r="{R - 4}"/>')
                    o.append(f'<rect x="{x - 8}" y="{y - 5.5}" width="16" height="11" stroke-width="1.2"/>'
                             f'<path d="M{x - 8},{y - 5.5} L{x},{y + 1} L{x + 8},{y - 5.5}" stroke-width="1.2"/>')
                half = R
            if n["text"]:
                lines = n["text"].count("\n") + 1
                lift = (lines - 1) * (FS - 1) * 0.58
                lab, anchor, tx = n["label"], "middle", x
                if lab == "b":
                    ty = y + half + 8 + (FS - 1) / 2 + lift
                elif lab == "t":
                    ty = y - half - 8 - (FS - 1) / 2 - lift
                else:  # "rt" / "lt": збоку над шлюзом
                    ty = y - half / 2 - (FS - 1) / 2 - lift
                    anchor, tx = ("start", x + half / 2 + 6) if lab == "rt" else ("end", x - half / 2 - 6)
                o.append(f'<g fill="#000" stroke="none">{self.text(tx, ty, n["text"], anchor=anchor, size=FS - 1)}</g>')
        o.append("</svg>")
        return "\n".join(o)


if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).parent))
    from diagrams import DIAGRAMS
    out = Path(sys.argv[1])
    for name, d in DIAGRAMS.items():
        (out / f"{name}.svg").write_text(d.svg(), encoding="utf-8")
        print(name, d.width, d.height)
