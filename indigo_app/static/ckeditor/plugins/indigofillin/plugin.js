/* An opaque inline preview. Original XML is owned by FillInPreserver, not CKEditor. */
CKEDITOR.plugins.add('indigofillin', {
  requires: 'widget',
  init: function(editor) {
    editor.widgets.add('indigofillin', {
      inline: true,
      draggable: false,
      allowedContent: 'span(!indigo-fill-in){width}[!data-fill-in-token,title]',
      requiredContent: 'span(indigo-fill-in)[data-fill-in-token]',
      upcast: function(element) {
        return element.name === 'span' && element.hasClass('indigo-fill-in') && !!element.attributes['data-fill-in-token'];
      }
    });
  }
});
