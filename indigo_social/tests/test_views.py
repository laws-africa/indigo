from django.test import testcases, override_settings
from django.contrib.auth.models import User
from django.urls import reverse

from indigo_social.badges import badges
from indigo_app.tests.utils import TEST_STORAGES


@override_settings(STORAGES=TEST_STORAGES)
class SocialViewsTest(testcases.TestCase):
    fixtures = ['languages_data', 'countries', 'user', 'editor']

    def setUp(self):
        self.assertTrue(self.client.login(username='email@example.com', password='password'))

    def test_contributor_page(self):
        response = self.client.get('/contributors/')
        self.assertEqual(response.status_code, 200)

    def test_contributor_with_plus_in_username(self):
        user = User.objects.create_user(username='editor+test')
        profile_url = f'/contributors/{user.username}'

        response = self.client.get(reverse('indigo_social:contributors'))
        self.assertContains(response, f'href="{profile_url}"')
        self.assertEqual(self.client.get(profile_url).status_code, 200)

    def test_profile_page(self):
        user = User.objects.first()
        response = self.client.get('/contributors/{}'.format(user.username))
        self.assertEqual(response.status_code, 200)

    def test_edit_user_profile(self):
        self.client.logout()
        response = self.client.get('/accounts/profile/')
        self.assertEqual(response.status_code, 302)

        self.assertTrue(self.client.login(username='email@example.com', password='password'))
        try:
            response = self.client.get('/accounts/profile/')
            self.assertEqual(response.status_code, 200)
        finally:
            self.client.logout()

    def test_activity_page(self):
        user = User.objects.first()
        response = self.client.get('/contributors/{}/activity/'.format(user.username))
        self.assertEqual(response.status_code, 200)

    def test_tasks_page_for_unknown_user_returns_404(self):
        url = reverse('indigo_social:user_tasks', kwargs={'username': 'missing!user'})
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_bage_list_page(self):
        response = self.client.get('/badges/')
        self.assertEqual(response.status_code, 200)

    def test_badge_detail_page(self):
        badge = list(badges.registry.values())[0]
        response = self.client.get('/badges/{}/'.format(badge.slug))
        self.assertEqual(response.status_code, 200)
