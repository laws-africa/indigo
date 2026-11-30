Explicit text formatting
========================

Tables, cells and paragraphs support these authored class tokens. More specific
settings override inherited settings; unrelated classes are preserved.

* ``akn--text-normal``: the PDF document's normal size; 100% in Law Widgets.
* ``akn--text-small``: 8 pt in PDF; 80% in Law Widgets.
* ``akn--text-xsmall``: 7 pt in PDF; 70% in Law Widgets.
* ``akn--text-xxsmall``: 6 pt in PDF; 60% in Law Widgets.
* ``akn--text-left``, ``akn--text-center``, ``akn--text-right`` and
  ``akn--text-justify``: explicit text alignment.
* ``akn--no-padding`` on a table or cell: remove cell padding, retaining borders.

Size tiers are anchored to document size, so repeating a class on a descendant
does not compound a reduction. HTML applications can set
``--akn-base-font-size`` on the document container to match their document size.
These utilities do not change generic Indigo's unclassified-table defaults.

The table editor groups table-wide size, alignment and padding controls in a
Bootstrap Table Formatting dropdown, including the whole-table Remove cell
borders checkbox. Border settings do not require a cell selection. A text-size
dropdown beside Bold, Italic and Underline applies to the selected cells; cell
alignment buttons remain in the toolbar. The table dropdown stays open while
changing its controls. Default removes only the chosen class group. Left writes an explicit class. Mixed cell sizes are shown
as Mixed; cell controls are disabled without a selection. Classified paragraphs
inside cells are preserved but have no general paragraph toolbar in this change.
The editor retains any deprecated table ``fontsize`` attribute directly from
the original XML when saving. HTML rendering, CKEditor filtering and HTML-to-AKN
conversion do not support that attribute; new controls do not create it.
Select Normal to override legacy wide-table sizing explicitly.

Saving table structure
----------------------

The table editor and PDF exporter use mirrored pure layout planners
(``TableLayout`` in ``indigo/table_layout.js`` and
``indigo_api/table_layout.py``), exercised against
the same ``indigo_api/tests/table_layout_cases.json`` fixtures. Both map complete
cell rectangles, including rowspans; retain every cell edge used by any row;
sum widths across unused divisions; and remap colspans to the retained grid.
Genuine merges remain. Nested tables are normalized independently.
Each planner instance holds the input rows and optional column widths;
``fromTable(table).plan()`` in JS and ``from_table(table).plan()`` in Python
are the DOM entry points. The JS class uses basic ES6 syntax, matching native
classes already used by the editor, without requiring class fields.

Explicit percentage widths constrain the grid at the actual cell positions.
Consistent row totals are normalized to 100%; unconstrained divisions use the
legacy width proportions. Conflicting or disconnected constraints, invalid
spans, and incomplete/overlapping grids are skipped by compaction. The ports
use the same strict span syntax and resource limits. Core PDF preprocessing
still repairs malformed/ragged grids for FOP separately, including removing
covered empty rows and subtracting the removed rows from crossing rowspans.

When compaction changes the column count, editor save records the resulting
visible width on every cell using existing percentage-width styles. This
preserves unequal widths through subsequent editing and PDF preprocessing.
Other style declarations, rowspans, classes, paragraph structure and identifiers
are retained. Cancel does not normalize source; there is no bulk migration.

This is a source-XML change when the user saves. Future PDF exports therefore
see the simplified column count for legacy automatic font/narrow-table rules;
explicit formatting and existing ``fontsize`` overrides are retained, and the
editor does not synthesize formatting classes to freeze those legacy defaults.

Browser regression checks
-------------------------

Install development dependencies, then run::

    CHROME_BIN=/path/to/chrome npm run test:table-editor

The test serves local fixtures and runs actual CKEditor filtering and
HTML-to-AKN conversion. It exercises unchanged save, formatting changes,
cancel, mixed selections, disabled controls, and explicit Left versus Default.
Set ``INDIGO_AKN_SOURCE=/path/to/indigo-akn`` to test an unreleased checkout;
otherwise the installed dependency is used. The updated converter is required.

Dependency release coordination
-------------------------------

The compiled assets in this review use Law Widgets commit
``a4d68bffc9c3c317996b9e991d079902921cfc65`` and indigo-akn commit
``8c352b22b03bf2d940965d2aff93f4d1edd82128``. Their source branches are
``as-table-classes`` in the corresponding repositories.

Package publication is a separate step. The npm manifests still reference the
existing published versions; update those dependencies and the lock file after
publishing the reviewed packages, before rebuilding assets for a release.


Inline form fields
------------------

AKN ``fillIn`` elements represent printed form fields, not interactive inputs.
The shared HTML and PDF renderers use the following rules:

* Empty ``<fillIn/>`` draws dots to the current content area's right edge, with
  a minimum writing space of 2 em. It must end its paragraph or explicit
  ``br``-delimited line. Supported owners are ``p``, ``listIntroduction`` and
  ``listWrapUp``; inline formatting may surround labels and line breaks.
* Empty ``<fillIn width="6em"/>`` draws a fixed-width dotted blank anywhere
  inline. Positive decimal lengths in em, mm, cm and pt are supported. Invalid
  lengths are ignored for layout, retaining the source attribute. A field with
  content then flows normally. An empty field behaves as widthless: flexible
  at a supported line end, otherwise a fixed 2em blank. Widthless fields outside
  supported owners also use a fixed 2em blank. Rendering does not terminate for
  unsupported widths or ambiguous placement.
* A nonempty field displays its text and nested markup without adding dots.
  An explicit width creates a wrapping inline box; without a width the content
  flows normally. Empty fields nested inside it still draw their own blanks.
  A declared-width field supplies their right edge; otherwise the containing
  paragraph does. Fixed lengths are not automatically reduced to fit.

Table fields end at the padded cell's content edge. Nested numbered provisions
keep their existing indentation and remain breakable. Literal dot runs in old
source XML are unaffected; there is no automatic source conversion.

``html_akn.xsl`` must remain self-contained: the editor loads its text into the
browser's XSLTProcessor, without resolving external includes/imports. Its field
validation helpers therefore mirror the PDF helper file locally.

HTML retains source ``width`` as ``data-width`` for round trips and emits a
validated CSS ``width`` for presentation. A ``width`` attribute on a span would
not control its size. Derived classes ``akn-fillIn--fixed``,
``akn-fillIn--line`` and ``akn-fillIn--content`` select the rendering mode.
``akn-fillIn--sized`` marks content with a validated, nonempty width; layout
must not infer width presence from raw ``data-width`` (which can be whitespace);
``akn-fillIn-container`` marks the local clipping boundary for a flexible rule.
These are structural renderer classes, not authored ``akn--`` utility classes.
Future editor conversion must remove derived classes while preserving source
metadata and content. Empty fields have an accessible label, using their title
or the translated ``fillInLabel`` parameter (default: "Blank field").

Use the corresponding Law Widgets styles with the new HTML transform. Editor
filtering, HTML-to-AKN conversion, package releases and dependency pins are
separate rollout steps; this renderer change alone does not enable authoring.

PDF field paragraphs render source children once in their original context,
then partition the resulting FO at explicit breaks. This preserves positional
rules, links and footnote IDs. Stock Xalan does not reliably evaluate reverse
axes on EXSLT result-tree fragments: use document-order union comparisons for
those partitions. Check line membership and source sequence with real FOP as
well as libxslt; successful PDF generation alone does not detect merged lines.
The focused suite includes a real-FOP regression using the production exporter.


Temporary PDF line-break markers
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

For a line owner containing flexible blanks, the shared ``akn:br`` template
emits a private ``field:break`` element (namespace ``urn:indigo:fill-in``) into
a temporary FO tree. For example::

    <p>Name <fillIn/><br/>Signature <fillIn/></p>

``fill-in-paragraph-content`` renders the source children once, then splits
that FO tree at each marker into separate ``fo:block`` lines. Inline wrappers
such as bold text and links are retained on each side of a break. Only lines
with flexible blanks get the last-line justification that stretches leaders;
plain closing lines retain ordinary spacing. A declared-width content field
processes its own markers before its FO is included in an outer paragraph,
keeping its line breaks and writing width local to that field.

``field:break`` and the private ``field:flexible`` leader attribute are internal
transformation state, not valid final formatting objects. Fragment copying
removes both; neither may appear in FO passed to FOP. Ordinary paragraphs
without flexible fields keep their established BR handling.

Every shared or downstream paragraph/line-owner override that can contain these
fields must delegate to ``fill-in-paragraph-content``, or to
``fill-in-inline-paragraph`` when it normally flattens the paragraph. Applying
children directly bypasses the consumer while the shared BR template still
produces markers. Test styled overrides as well as ordinary paragraphs, assert
that final FO contains no elements or attributes in the private namespace, and
verify line membership and exact source sequence with stock FOP/Xalan.


Declared-width content fields lift rendered footnote bodies outside their
``fo:inline-container`` reference area: stock FOP otherwise omits those bodies
from the PDF without an error. The field is anchored as a footnote citation,
with all original visible references kept inside the box and their bodies
collected in source order. The collector retains ordered inherited text
presentation through neutral blocks only on paths containing note bodies,
while preserving each body's explicit resets and omitting reference-area
geometry. Nested content fields repeat that lifting until no footnote remains
inside an inline-container. Body relocation is intentional;
check main-text order and note-body order separately in FO, and check body
presence/cardinality in the actual PDF. Coordinate-based PDF extraction may
interleave independently wrapped inline boxes with surrounding text.


Tolerant field layout
~~~~~~~~~~~~~~~~~~~~

Only supported positive finite decimal em/mm/cm/pt widths bound nested fields.
An invalid-width content wrapper stays inline, so a nested blank's right edge
and following content come from the next valid field or paragraph owner.
Blank width metadata is treated as absent. The renderer helpers return safe
layout decisions without terminating xsl:message diagnostics, while retaining
original source metadata.

Line ownership stops at independent note, table-cell and structural-quotation
boundaries. A supported paragraph or valid-width field inside such a boundary
owns its own lines; unsupported direct content uses fixed 2em blanks. Ordinary
inline quoted text continues sharing its paragraph's line owner.

Keep the HTML and PDF helper copies consistent. Browser and stock-FOP tests
cover matching width, ownership and placement behavior, including nested fields
and malformed width values.

Table editor field preservation
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

The table editor uses CKEditor 4.13.0 with that release's optional widget,
lineutils and widgetselection plugins. The runtime bundle is unchanged.
``indigo_app/static/ckeditor/build-config.js`` records the build options;
``README.indigo.md`` alongside it explains the additional runtime files.

Each outermost ``fillIn`` becomes a noneditable inline widget. Its preview shows
text/dots and reuses the renderer's validated width. Surrounding table text and
formatting remain editable. A nested field stays inside the outer widget; this
implementation does not provide controls to edit a field's contents, attributes or
width. Use text mode for those changes. Existing restrictions on notes, lists
and embedded structures remain in place.

``Indigo.FillInPreserver`` has no dependency on CKEditor. It clones the original
outermost XML subtrees, including nested fields, namespaces, attributes,
whitespace and source order. It associates them with random session tokens.
Before ordinary HTML-to-AKN conversion, a detached HTML copy substitutes plain
text markers for the widgets. After conversion, the preservation layer replaces
those markers with imported copies of the original XML. Preview text and styles
are never used to reconstruct the source. No token or widget markup is stored.

Save compares ordered live/serialized token sequences and checks that conversion
retained every marker in order. Unknown tokens or preservation failures leave the editor
open and the source unchanged. Conversion and normalization finish on detached
XML before source replacement. The document model must accept replacement before
the editor closes or signals success; a rejected edit remains open for correction
and retry. Cancel restores the original rendered table and never writes XML.
The session retains its original source table independently of the live HTML, so
Save and Cancel also work after all editable content has been deleted. CKEditor data restoration and undo replace DOM nodes, so the editor rebinds
its table reference and width observers after these operations.

Deletion and copying within one editing session operate on whole widgets.
Duplicate fields are cloned and the document model's normal eId rewriting makes
their identifiers unique. Tokens pasted from another session cannot be resolved:
Save reports an error and leaves editing open. Cross-session clipboard transfer
and field-authoring controls are not provided by this implementation.

Run ``npm run test:table-editor`` with ``CHROME_BIN`` set to Chrome and, when
using an unpublished converter checkout, ``INDIGO_AKN_SOURCE`` set to its absolute
path. The test covers the independent preservation API and actual CKEditor with
the shared XML-to-HTML stylesheet, including nested/empty/content fields,
unchanged and edited saves, cancel, delete/undo, duplication, unique identifiers,
source/preview mismatch and safe failures. Optional ``FILL_IN_EDITOR_SCREENSHOT``
and ``FILL_IN_EDITOR_EVIDENCE`` paths capture the preview and source/saved XML.
