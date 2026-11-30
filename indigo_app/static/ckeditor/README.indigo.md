# Indigo's CKEditor build

`ckeditor.js` is the existing **4.13.0** custom build. `build-config.js` records
its original builder configuration plus the optional widget dependencies added
for the table-field implementation. It was recovered from the matching historical
manifest; changing that manifest alone does not change the running editor.
The old builder download links select the latest release, not necessarily 4.13.0.

The runtime bundle has not been rebuilt or upgraded. The following unmodified
optional plugins come from the official CKEditor **4.13.0** source tag:

- `plugins/widget/`: `plugin.js`, translations and drag-handle images;
- `plugins/lineutils/plugin.js`;
- `plugins/widgetselection/plugin.js`.

Source: https://github.com/ckeditor/ckeditor4/tree/4.13.0/plugins

The upstream license is in `LICENSE.md`; upstream copyright headers are retained.
To reproduce the additions, download the 4.13.0 source archive and copy exactly
those files/directories. Do not copy plugins from a different installed version
of CKEditor. Widget also depends on clipboard, which is already in this build.

`plugins/indigofillin/plugin.js` is Indigo's own small inline-widget adapter.
The table editor enables it through `extraPlugins: 'indigofillin'`. CKEditor's
loader resolves widget, lineutils and widgetselection from these directories.
They do not need to be compiled into `ckeditor.js` for this implementation.
The custom adapter must be retained separately if a later builder run incorporates
the upstream plugins. Its preview styles live in `_documents.scss`, since the
editor is inline and shares the document's stylesheet.

Original XML is owned by `Indigo.FillInPreserver`, not the widget or its HTML.
See `docs/dev/formatting.rst` for the preservation contract and browser tests.
