from types import SimpleNamespace
from unittest.mock import Mock, patch

from django.core.files.base import ContentFile
from django.http import HttpResponse
from django.test import SimpleTestCase

from indigo.tasks import TaskBroker
from indigo_api.models import PublicationDocument
from indigo_app.views.works import publication_document_response


class PublicationDocumentResponseTest(SimpleTestCase):
    @patch('indigo_app.views.works.plugins.for_work')
    def test_uses_publication_document_resolver(self, for_work):
        publication_document = SimpleNamespace(work=object(), file=None)
        expected = HttpResponse(status=307)
        resolver = for_work.return_value
        resolver.get_response.return_value = expected

        response = publication_document_response(publication_document)

        self.assertIs(response, expected)
        for_work.assert_called_once_with(
            'publication-document-resolver',
            publication_document.work,
        )
        resolver.get_response.assert_called_once_with(publication_document)


class PublicationDocumentFileTest(SimpleTestCase):
    @patch('indigo_api.models.works.plugins.for_work')
    def test_uses_publication_document_resolver(self, for_work):
        publication_document = SimpleNamespace(
            work=object(),
            file=None,
            trusted_url=None,
        )
        expected = ContentFile(b'gazette')
        resolver = for_work.return_value
        resolver.get_file.return_value = expected

        file = PublicationDocument.get_resolved_file(publication_document)

        self.assertIs(file, expected)
        resolver.get_file.assert_called_once_with(publication_document)


class PublicationDocumentTaskFileTest(SimpleTestCase):
    @patch('indigo.tasks.TaskFile')
    def test_uses_resolved_publication_document_file(self, TaskFile):
        publication_file = ContentFile(b'gazette')
        publication_document = SimpleNamespace(
            trusted_url=None,
            get_resolved_file=Mock(return_value=publication_file),
            filename='gazette.pdf',
        )
        task = SimpleNamespace(
            work=SimpleNamespace(publication_document=publication_document),
            save=Mock(),
        )
        broker = TaskBroker.__new__(TaskBroker)
        broker.save_input_file_using_publication_document_info = Mock()

        broker.make_input_task_file(task, use_publication_document=True)

        publication_document.get_resolved_file.assert_called_once_with()
        self.assertEqual('gazette.pdf', TaskFile.return_value.file.name)
        broker.save_input_file_using_publication_document_info.assert_called_once_with(
            TaskFile.return_value,
            task,
            publication_document,
        )


class PublicationFinderFieldsTest(SimpleTestCase):
    def test_expression_field_accepts_expressions_regardless_of_doctype(self):
        from django.core.exceptions import ValidationError
        from indigo_app.forms.works import PublicationExpressionUriField
        field = PublicationExpressionUriField(required=False)
        uri = '/akn/za/officialGazette/government-gazette/2024-01-01/1/eng@2024-01-01'
        self.assertEqual(uri, field.clean(uri))
        act_uri = '/akn/za/act/2024/1/eng@2024-01-01'
        self.assertEqual(act_uri, field.clean(act_uri))
        self.assertEqual('', field.clean(''))
        for invalid in ['/akn/za/act/2024/1', '/akn/za/officialGazette/government-gazette/2024-01-01/1', 'https://example.com/x.pdf']:
            with self.subTest(invalid=invalid), self.assertRaises(ValidationError):
                field.clean(invalid)


class PublicationDocumentTrustedUrlTaskTest(SimpleTestCase):
    @patch('indigo.tasks.TaskFile')
    def test_task_uses_trusted_url_when_no_file_resolves(self, TaskFile):
        publication = SimpleNamespace(
            trusted_url='https://government.example/original.pdf',
            expression_frbr_uri='/akn/za/officialGazette/government-gazette/2024-01-01/1/eng@2024-01-01',
            get_resolved_file=Mock(return_value=None), filename='gazette.pdf',
        )
        task = SimpleNamespace(work=SimpleNamespace(publication_document=publication), save=Mock())
        broker = TaskBroker.__new__(TaskBroker)
        broker.save_input_file_using_publication_document_info = Mock()
        broker.make_input_task_file(task, use_publication_document=True)
        self.assertEqual(publication.trusted_url, task.input_file.url)
        publication.get_resolved_file.assert_called_once_with()
        broker.save_input_file_using_publication_document_info.assert_called_once_with(
            task.input_file, task, publication)


class UploadedPublicationPriorityTest(SimpleTestCase):
    @patch('indigo_api.models.works.plugins.for_work')
    def test_uploaded_file_does_not_consult_provider(self, for_work):
        uploaded = ContentFile(b'uploaded PDF')
        publication = SimpleNamespace(file=uploaded, trusted_url='https://old.example/file.pdf')
        self.assertIs(uploaded, PublicationDocument.get_resolved_file(publication))
        for_work.assert_not_called()

    @patch('indigo_app.views.works.view_attachment')
    @patch('indigo_app.views.works.plugins.for_work')
    def test_uploaded_download_does_not_consult_provider(self, for_work, view_attachment):
        publication = SimpleNamespace(file=ContentFile(b'uploaded PDF'))
        self.assertIs(view_attachment.return_value, publication_document_response(publication))
        for_work.assert_not_called()
