from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('indigo_api', '0063_placesettings_document_notice'),
    ]

    operations = [
        migrations.AddField(
            model_name='publicationdocument',
            name='expression_frbr_uri',
            field=models.CharField(
                'expression FRBR URI', max_length=2048, null=True, blank=True,
                help_text='The expression FRBR URI of the gazette containing this publication document.',
            ),
        ),
    ]
