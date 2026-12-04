"""Table layout planning, mirrored by indigo/table_layout.js.

Shared fixtures exercise both implementations. The planners work from cell
attributes, and export preparation writes the resulting styles to a render copy.

Per-cell borders use classes such as ``akn--border-top`` to show a side and
``akn--no-border-top`` to hide it. With no override, a side follows the table's
border setting. A suffix like ``-1-2`` selects a zero-based, half-open range of
grid segments along the side of a spanning cell.

Both cells facing an edge share one setting. The shorter side stores the
override, with ties broken by grid order. HTML and PDF draw whole cell sides
with collapsed borders. If they cannot draw a segment without closing an
intentional gap, they leave the segment undrawn and retain the authored setting.
"""
import math
import re


class TableLayout:
    """Plan a table grid and widths without mutating its source DOM.

    Keep the algorithm in sync with the browser TableLayout class.
    """

    MAX_COLUMNS = 10000
    MAX_GRID_SLOTS = 1000000
    EPSILON = 1e-7
    SPAN = re.compile(r'^[0-9]+$')
    WIDTH = re.compile(r'\s*((?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?)\s*%\s*', re.I)

    def __init__(self, rows, column_widths=None):
        self.rows = rows
        self.column_widths = column_widths

    @classmethod
    def from_table(cls, table):
        """Read an AKN table's own cell attributes and column widths for planning."""
        return cls(cls.table_rows(table), cls.table_column_widths(table))

    @staticmethod
    def parse_span(value):
        if value is None or value == '':
            return 1
        if not isinstance(value, str) or not TableLayout.SPAN.fullmatch(value):
            return None
        value = value.lstrip('0') or '0'
        if len(value) > 5:
            return None
        number = int(value)
        return number if 1 <= number <= TableLayout.MAX_COLUMNS else None

    @staticmethod
    def percentage_width(style):
        # The last width declaration is authoritative, as in CSS.
        declarations = [part.split(':', 1)[1] for part in (style or '').split(';')
                        if ':' in part and part.split(':', 1)[0].strip().lower() == 'width']
        match = TableLayout.WIDTH.fullmatch(declarations[-1]) if declarations else None
        number = float(match[1]) if match else None
        return number if number is not None and math.isfinite(number) and number <= 100 else None

    @staticmethod
    def table_rows(table):
        ns = {'a': table.nsmap.get(None) or table.tag.split('}')[0][1:]}
        return [[{'colspan': c.get('colspan'), 'rowspan': c.get('rowspan'), 'style': c.get('style', ''),
                  'class': c.get('class', '')}
                 for c in r.xpath('a:td | a:th', namespaces=ns)]
                for r in table.findall(f'{{{ns["a"]}}}tr')]

    def geometry(self):
        """Place cells on the grid using their row and column spans.

        PDF preprocessing uses the result to size columns. The width and border
        planners also use it. Return None if the spans fail to form a usable
        rectangular grid.
        """
        rows = self.rows
        occupied = [[] for _ in rows]
        cells = []
        divisions = {0}
        columns = 0
        for y, row in enumerate(rows):
            start = 0
            for index, cell in enumerate(row):
                while True:
                    covering = next((r for r in occupied[y] if r[0] <= start < r[1]), None)
                    if covering is None:
                        break
                    start = covering[1]
                colspan, rowspan = TableLayout.parse_span(cell.get('colspan')), TableLayout.parse_span(cell.get('rowspan'))
                if colspan is None or rowspan is None or y + rowspan > len(rows):
                    return None
                end = start + colspan
                if end > TableLayout.MAX_COLUMNS:
                    return None
                for r in range(y, y + rowspan):
                    if any(start < right and left < end for left, right in occupied[r]):
                        return None
                    occupied[r].append((start, end))
                divisions.update((start, end))
                cells.append({'row': y, 'index': index, 'start': start, 'end': end, 'rowspan': rowspan})
                columns = max(columns, end)
                start = end
        if not columns or columns * len(rows) > TableLayout.MAX_GRID_SLOTS or any(sum(right - left for left, right in row) != columns for row in occupied):
            return None
        return {'cells': cells, 'columns': columns, 'divisions': sorted(divisions)}

    BORDER_SIDES = ('top', 'right', 'bottom', 'left')
    BORDER_TOKEN = re.compile(r'^akn--(no-)?border-(top|right|bottom|left)(?:-([0-9]{1,5})-([0-9]{1,5}))?$')

    def border_grid(self):
        """Map each cell side to its elementary edges and the facing side."""
        layout = self.geometry()
        if layout is None:
            return None
        sides, owners = [], {}
        for cell in layout['cells']:
            r, c, end = cell['row'], cell['start'], cell['end']
            bottom = r + cell['rowspan']
            perimeter = (
                [f'h:{r}:{x}' for x in range(c, end)],
                [f'v:{end}:{y}' for y in range(r, bottom)],
                [f'h:{bottom}:{x}' for x in range(c, end)],
                [f'v:{c}:{y}' for y in range(r, bottom)],
            )
            for segments in perimeter:
                for edge in segments:
                    owners.setdefault(edge, []).append(len(sides))
                sides.append(segments)
        return layout, sides, owners

    def border_plan(self, default='grid', edits=()):
        """Resolve shared edges for HTML and PDF export, independent of widths.

        Read the per-side classes as overrides on grid segments, then apply any
        supplied edits. Return one set of tokens for the overrides and a
        separate set of whole-side border styles for the renderer.
        """
        grid = self.border_grid()
        if grid is None:
            return None
        layout, sides, owners = grid
        overrides = {}
        for i, cell in enumerate(layout['cells']):
            classes = self.rows[cell['row']][cell['index']].get('class', '').split()
            for token in sorted(set(classes)):
                match = self.BORDER_TOKEN.fullmatch(token)
                if not match:
                    continue
                off, side, start, stop = match.groups()
                side_id = i * 4 + self.BORDER_SIDES.index(side)
                segments = sides[side_id]
                a, b = (int(start), int(stop)) if start is not None else (0, len(segments))
                if 0 <= a < b <= len(segments):
                    for edge in segments[a:b]:
                        # For conflicting hand-written tokens, Off wins.
                        overrides[edge] = overrides.get(edge, True) and not off
        for indices, side, state in edits:
            for index in indices:
                for edge in sides[index * 4 + self.BORDER_SIDES.index(side)]:
                    if state == 'default':
                        overrides.pop(edge, None)
                    else:
                        overrides[edge] = state == 'on'

        # Encode sparse intent once. Short sides naturally represent a partial
        # edge of their longer neighbour; ranges cover the remaining cases.
        owned = [{} for _ in sides]
        for edge, state in overrides.items():
            side_id = min(owners[edge], key=lambda n: (len(sides[n]), n))
            owned[side_id][edge] = state
        tokens = [[] for _ in layout['cells']]
        for side_id, segments in enumerate(sides):
            index, direction = divmod(side_id, 4)
            a = 0
            while a < len(segments):
                state = owned[side_id].get(segments[a])
                b = a + 1
                while b < len(segments) and owned[side_id].get(segments[b]) == state:
                    b += 1
                if state is not None:
                    prefix = 'akn--border-' if state else 'akn--no-border-'
                    suffix = '' if a == 0 and b == len(segments) else f'-{a}-{b}'
                    tokens[index].append(prefix + self.BORDER_SIDES[direction] + suffix)
                a = b

        visible = {edge for edge, adjacent in owners.items() if overrides.get(
            edge, default == 'grid' or (default == 'outer' and len(adjacent) == 1))}
        hidden = {n for n, side in enumerate(sides) if visible.isdisjoint(side)}
        barred = {n for edge, adjacent in owners.items()
                  if edge not in visible and hidden.isdisjoint(adjacent) for n in adjacent}
        paint = ['none'] * len(sides)
        covered = set()
        omitted = []
        for edge in sorted(visible):
            if edge in covered:
                continue
            eligible = [n for n in owners[edge] if n not in barred]
            if not eligible:
                omitted.append(edge)
                continue
            painter = min(eligible, key=lambda n: (-len(sides[n]), n))
            paint[painter] = 'solid'
            for segment in sides[painter]:
                if segment in visible:
                    covered.add(segment)
                else:
                    for mask in owners[segment]:
                        if mask in hidden:
                            paint[mask] = 'hidden'
        states = []
        for segments in sides:
            values = {overrides.get(edge) for edge in segments}
            states.append('mixed' if len(values) != 1 else
                          {None: 'default', True: 'on', False: 'off'}[values.pop()])
        return {
            'tokens': tokens, 'paint': [paint[i:i + 4] for i in range(0, len(paint), 4)],
            'states': [states[i:i + 4] for i in range(0, len(states), 4)],
            'visible': sorted(visible), 'omitted': omitted,
            'overrides': [[edge, overrides[edge]] for edge in sorted(overrides)],
            'active': bool(overrides),
        }

    @classmethod
    def has_cell_borders(cls, root):
        """Let the HTML renderer check whether it needs a copy for border preparation."""
        return any(cls.BORDER_TOKEN.fullmatch(token)
                   for cell in root.xpath('descendant-or-self::*[(local-name()="td" or local-name()="th") and @class]')
                   for token in cell.get('class').split())

    @classmethod
    def prepare_borders(cls, root):
        """Annotate tables with per-cell overrides on an export copy before XSLT.

        HTML export calls this before transformation. PDF export calls it after
        sizing and repairing tables. Both stylesheets use the computed
        ``render-border-*`` attributes to draw the cell sides.
        """
        for table in root.iter():
            if not isinstance(table.tag, str) or table.tag.split('}')[-1] != 'table':
                continue
            ns = {'a': table.tag.split('}')[0][1:]}
            cells = table.xpath('a:tr/a:td | a:tr/a:th', namespaces=ns)
            if not any(cls.BORDER_TOKEN.fullmatch(token)
                       for cell in cells for token in cell.get('class', '').split()):
                continue
            classes = table.get('class', '').split()
            if 'akn--no-border' in classes or any(
                    'akn--no-border' in cell.get('class', '').split() for cell in cells):
                default = 'none'
            elif 'akn--no-inner-borders' in classes:
                default = 'outer'
            else:
                default = 'grid'
            plan = cls.from_table(table).border_plan(default)
            if plan and plan['active']:
                table.set('render-cell-borders', 'true')
                for cell, styles in zip(cells, plan['paint']):
                    for side, style in zip(cls.BORDER_SIDES, styles):
                        cell.set(f'render-border-{side}', style)

    def legacy_widths(self, layout):
        """Historical width policy, using actual cell positions instead of offsets."""
        rows = self.rows
        widths = [0.0] * layout['columns']
        for cell in layout['cells']:
            width = TableLayout.percentage_width(rows[cell['row']][cell['index']].get('style'))
            if cell['end'] - cell['start'] == 1 and not widths[cell['start']] and width is not None:
                widths[cell['start']] = math.floor(width)
        total = sum(widths)
        missing = [i for i, w in enumerate(widths) if not w]
        if total > 100 and missing:
            widths = [0.0] * len(widths)
            missing = list(range(len(widths)))
            total = 0
        default = math.floor((100 - total) / (len(missing) or 1))
        for i in missing:
            widths[i] = default
        total = sum(widths)
        if total <= 0 or any(w <= 0 for w in widths):
            return [100 / len(widths)] * len(widths)
        return [w * 100 / total for w in widths]

    def resolve_widths(self, layout):
        """Resolve column widths for PDF sizing and table compaction.

        Use a valid colgroup when present. Otherwise infer column boundaries
        from cell widths and interpolate the unused divisions.
        """
        rows, column_widths = self.rows, self.column_widths
        count = layout['columns']
        if column_widths is not None:
            if len(column_widths) != count or any(type(w) not in (float, int) or not math.isfinite(w) or w <= 0 for w in column_widths):
                return None
            if abs(sum(column_widths) - 100) > TableLayout.EPSILON:
                return None
            return list(column_widths)
        # Complete, consistent cell-width constraints preserve editor-saved grids.
        # Known cell edges constrain the grid; interpolate only unused divisions.
        edges = [[] for _ in range(count + 1)]
        for cell in layout['cells']:
            width = TableLayout.percentage_width(rows[cell['row']][cell['index']].get('style'))
            if width is None:
                continue
            a, b = cell['start'], cell['end']
            edges[a].append((b, width))
            edges[b].append((a, -width))
        positions = [None] * (count + 1)
        positions[0] = 0.0

        def propagate(queue):
            for a in queue:
                for b, width in edges[a]:
                    value = positions[a] + width
                    if positions[b] is None:
                        positions[b] = value
                        queue.append(b)
                    elif abs(positions[b] - value) > TableLayout.EPSILON:
                        return False
            return True

        if not propagate([0]):
            return None
        if positions[-1] is not None:
            if positions[-1] <= 0:
                return None
            scale = 100 / positions[-1]
            positions = [p * scale if p is not None else None for p in positions]
        else:
            positions[-1] = 100.0
            if not propagate([count]):
                return None
        if any(positions[a] is None for a in range(count + 1) if edges[a]):
            return None
        defaults = self.legacy_widths(layout)
        cumulative = [0.0]
        for width in defaults:
            cumulative.append(cumulative[-1] + width)
        known = [i for i, p in enumerate(positions) if p is not None]
        for left, right in zip(known, known[1:]):
            for i in range(left + 1, right):
                fraction = (cumulative[i] - cumulative[left]) / (cumulative[right] - cumulative[left])
                positions[i] = positions[left] + (positions[right] - positions[left]) * fraction
        widths = [b - a for a, b in zip(positions, positions[1:])]
        return widths if all(w > 0 for w in widths) else None

    @staticmethod
    def clean_width(value):
        nearest = math.floor(value + 0.5)
        return float(nearest) if nearest > 0 and abs(value - nearest) < 1e-10 else value

    def plan(self):
        """Plan span and width compaction for export preprocessing.

        Combine adjacent columns where no cell starts or ends between them,
        preserving each cell's width. Keep the original divisions when a ranged
        border override depends on them. Return None if compaction is unsafe.
        """
        layout = self.geometry()
        if layout is None:
            return None
        widths = self.resolve_widths(layout)
        if widths is None:
            return None
        # A range uses offsets in the original grid. Keep its divisions
        # until the authored ranges are removed.
        if any(self.BORDER_TOKEN.fullmatch(token) and token[-1:].isdigit()
               for row in self.rows for cell in row for token in cell.get('class', '').split()):
            layout['divisions'] = list(range(layout['columns'] + 1))
        positions = {division: i for i, division in enumerate(layout['divisions'])}
        cumulative = [0.0]
        for width in widths:
            cumulative.append(cumulative[-1] + width)
        compact_widths = [TableLayout.clean_width(cumulative[b] - cumulative[a]) for a, b in zip(layout['divisions'], layout['divisions'][1:])]
        for cell in layout['cells']:
            cell['colspan'] = positions[cell['end']] - positions[cell['start']]
            cell['width'] = TableLayout.clean_width(cumulative[cell['end']] - cumulative[cell['start']])
        return {**layout, 'widths': widths, 'compact_widths': compact_widths}

    @staticmethod
    def table_column_widths(table):
        ns = table.tag.split('}')[0][1:]
        groups = table.findall(f'{{{ns}}}colgroup')
        if not groups:
            return None
        if len(groups) != 1:
            return []
        result = []
        for col in groups[0].findall(f'{{{ns}}}col'):
            width = col.get('width', '')
            number = TableLayout.percentage_width('width:' + width) if set(col.attrib) == {'width'} else None
            if number is None:
                return []
            result.append(number)
        return result
